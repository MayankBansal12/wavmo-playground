import type { Transaction } from "@tiptap/pm/state";
import type { JSONContent } from "@tiptap/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { WritingPosition } from "./Editor";
import { blankDoc, sampleDoc } from "./sample";
import { docKey, load, readDocument, recoverVersions, WELCOME_REVISION, writeDocument } from "./store";

type Change = { previous?: JSONContent; doc: JSONContent; next: string; key: string };
type Checkpoint = Change & { base: string; predecessors?: string[] };

function getSession(key: string) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
function setSession(key: string, value?: string) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* Still save to IndexedDB when session storage isn't available. */ }
}

export function useDocSaver(id:string, onError: (message: string | null) => void, position: () => WritingPosition | undefined) {
  const UNSAVED = docKey(id,"wavmo.unsaved");
  const POSITION = docKey(id,"wavmo.position");
  const DRAFT = docKey(id,"wavmo.draft");
  const pending = useRef<JSONContent | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const revision = useRef("");
  const pendingRevision = useRef("");
  const key = useRef("");
  const baseline = useRef<JSONContent | undefined>(undefined);
  const queue = useRef<Change[]>([]);
  const failed = useRef<Change | null>(null);
  const activeWrite = useRef<Promise<void> | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [conflict, setConflict] = useState(false);

  // Choose the base only after the preceding transaction has settled. An
  // aborted write leaves the last committed revision available for retry.
  const commit = async () => {
    while (queue.current.length) {
      const change = queue.current[0];
      try {
        const conflict = await writeDocument(id, change.doc, revision.current, change.next, change.key, change.previous, baseline.current);
        if (conflict) {
          setSession(DRAFT, change.key);
          setConflict(true);
        } else {
          baseline.current = change.doc;
        }
        revision.current = conflict ? change.key : change.next;
        failed.current = null;
        if (queue.current.length === 1) setSession(UNSAVED);
        onError(null);
      } catch (e) {
        failed.current = change;
        onError("Couldn't save your changes. " + String(e));
      }
      queue.current.shift();
    }
    activeWrite.current = undefined;
    if (!failed.current && !pending.current) setSaving(false);
  };

  const write = (change: Change) => {
    pending.current = null;
    queue.current.push(change);
    setSaving(true);
    return activeWrite.current ??= commit();
  };

  const open = async () => {
    const welcome = id === "main" && !getSession(UNSAVED) && !getSession(DRAFT)
      && new URLSearchParams(location.search).get("start") !== "blank";
    const current = await readDocument(id, welcome ? sampleDoc : undefined);
    revision.current = current.revision;
    await recoverVersions(id).catch(() => onError("Couldn’t recover a local version. Reload to retry."));

    const draft = getSession(DRAFT);
    key.current = draft ?? "draft-" + crypto.randomUUID();
    let checkpoint: Checkpoint | undefined;
    try {
      checkpoint = JSON.parse(getSession(UNSAVED) ?? "null");
    } catch { /* Use the stored document if a last-second backup is unreadable. */ }
    if (checkpoint?.doc) {
      // An earlier write from this tab may have committed after pagehide.
      // Never adopt an unrelated revision read from another tab.
      if (!checkpoint.predecessors?.includes(current.revision)) revision.current = checkpoint.base;
      key.current = checkpoint.key;
      await write(checkpoint);
      setRecovered(true);
      return checkpoint.doc;
    }
    if (draft) {
      const local = await load<JSONContent>(draft);
      if (local) {
        revision.current = draft;
        setConflict(true);
        return local;
      }
    }
    baseline.current = current.doc ?? blankDoc;
    return current.doc;
  };

  const pendingChange = () => {
    clearTimeout(timer.current);
    const doc = pending.current;
    if (!doc) return queue.current.length ? undefined : failed.current;
    return { doc, next: pendingRevision.current, key: key.current };
  };

  const flush = () => {
    const change = pendingChange();
    if (change) return write(change);
  };

  const checkpoint = () => {
    // Let an active canvas supply its vectors before the async SVG is ready.
    const detail: { tr?: Transaction } = {};
    window.dispatchEvent(new CustomEvent("inkwrite:checkpoint", { detail }));
    if (detail.tr) {
      pending.current = detail.tr.doc.toJSON();
      pendingRevision.current = crypto.randomUUID();
    }
    // Firefox can interrupt pagehide. Keep pending intact until the backup
    // is recorded so visibilitychange can retry if needed.
    const change = pendingChange();
    const backup = change ?? queue.current.at(-1);
    if (backup) {
      const predecessors = queue.current.filter(item => item !== backup).map(item => item.next);
      setSession(UNSAVED, JSON.stringify({ ...backup, base: revision.current, predecessors }));
    }
    const caret = position();
    const version = getSession(DRAFT) ?? backup?.next ?? revision.current;
    setSession(POSITION, caret && JSON.stringify({ ...caret, revision: version }));
    if (change) void write(change);
  };
  const onClose = useEffectEvent(checkpoint);
  const onHide = useEffectEvent(() => {
    if (document.visibilityState === "hidden") onClose();
  });
  useEffect(() => {
    window.addEventListener("pagehide", onClose);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onClose);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  return {
    open, conflict, saving, recovered,
    // The assistant pins its source before a debounced save reaches disk.
    version: () => pending.current ? pendingRevision.current :
      queue.current.at(-1)?.next ?? failed.current?.next ?? revision.current,
    async leave() {
      checkpoint();
      await activeWrite.current;
      // Never discard a failed write or a late canvas export on navigation.
      if (pending.current) await flush();
      if (pending.current || failed.current || queue.current.length) throw new Error("Your changes haven’t finished saving. Please try again.");
    },
    resume(): WritingPosition | undefined {
      try {
        const saved = JSON.parse(getSession(POSITION) ?? "null");
        const current = getSession(DRAFT) ?? revision.current;
        if (current && saved?.revision === current && Number.isInteger(saved.head)) return saved;
      } catch { /* Fall back to the document's default position. */ }
      if (revision.current === WELCOME_REVISION) {
        return { head: 1, scroll: 0 };
      }
    },
    async latest(prepare: (doc: JSONContent) => Promise<void>) {
      flush();
      await activeWrite.current;
      if (queue.current.length || failed.current || pending.current) return;
      const current = await readDocument(id);
      if (!current.doc) return;
      await prepare(current.doc);
      // Leave this tab on its draft if it received input during the read.
      if (queue.current.length || failed.current || pending.current) return;
      setSession(DRAFT);
      key.current = "draft-" + crypto.randomUUID();
      revision.current = current.revision;
      baseline.current = current.doc;
      setConflict(false);
      setRecovered(false);
      return current.doc;
    },
    later(doc: JSONContent) {
      setSaving(true);
      pendingRevision.current = crypto.randomUUID();
      pending.current = doc;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 300);
    },
    replace(doc: JSONContent, previous?: JSONContent) {
      clearTimeout(timer.current);
      void write({ doc, previous, next: crypto.randomUUID(), key: key.current });
    },
  };
}
