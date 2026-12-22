import type { JSONContent } from "@tiptap/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { WritingPosition } from "./Editor";
import { blankDoc, sampleDoc } from "./sample";
import { docKey, load, readDocument, WELCOME_REVISION, writeDocument } from "./store";

type Checkpoint = { previous?: JSONContent; doc: JSONContent; base: string; next: string; key: string };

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
  const writing = useRef<Checkpoint | null>(null);
  const activeWrite = useRef<Promise<void> | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [conflict, setConflict] = useState(false);

  const commit = async (change: Checkpoint) => {
    pending.current = null;
    writing.current = change;
    revision.current = change.next;
    setSaving(true);
    try {
      if (await writeDocument(id, change.doc, change.base, change.next, change.key, change.previous, baseline.current)) {
        setSession(DRAFT, change.key);
        setConflict(true);
      } else {
        baseline.current = change.doc;
      }
      if (writing.current === change) {
        writing.current = null;
        setSession(UNSAVED);
        if (!pending.current) setSaving(false);
      }
      onError(null);
    } catch (e) {
      onError("Couldn't save your changes. " + String(e));
    }
  };

  const write = (change: Checkpoint) => {
    activeWrite.current = commit(change);
    return activeWrite.current;
  };

  const open = async () => {
    const welcome = id === "main" && !getSession(UNSAVED) && !getSession(DRAFT)
      && new URLSearchParams(location.search).get("start") !== "blank";
    const current = await readDocument(id, welcome ? sampleDoc : undefined);
    revision.current = current.revision;

    const draft = getSession(DRAFT);
    key.current = draft ?? "draft-" + crypto.randomUUID();
    let checkpoint: Checkpoint | undefined;
    try {
      checkpoint = JSON.parse(getSession(UNSAVED) ?? "null");
    } catch { /* Use the stored document if a last-second backup is unreadable. */ }
    if (checkpoint?.doc) {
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
    if (!doc) return;
    return { doc, base: revision.current, next: pendingRevision.current, key: key.current };
  };

  const flush = () => {
    const change = pendingChange();
    if (change) return write(change);
  };

  const checkpoint = () => {
    // Let an active canvas supply its vectors before the async SVG is ready.
    window.dispatchEvent(new CustomEvent("wavmo:checkpoint", { detail: pending }));
    // Firefox can interrupt pagehide. Keep pending intact until the backup
    // is recorded so visibilitychange can retry if needed.
    const change = pendingChange();
    const backup = change ?? writing.current;
    if (backup) setSession(UNSAVED, JSON.stringify(backup));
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
    version: () => pending.current ? pendingRevision.current : revision.current,
    async leave() {
      checkpoint();
      await activeWrite.current;
      // Never discard a failed write or a late canvas export on navigation.
      if (pending.current) await flush();
      if (pending.current || writing.current) throw new Error("Your changes haven’t finished saving. Please try again.");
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
      if (writing.current || pending.current) return;
      const current = await readDocument(id);
      if (!current.doc) return;
      await prepare(current.doc);
      // Leave this tab on its draft if it received input during the read.
      if (writing.current || pending.current) return;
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
      void write({ doc, previous, base: revision.current, next: crypto.randomUUID(), key: key.current });
    },
  };
}
