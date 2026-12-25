import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Editor, JSONContent } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { sendableSteps } from "prosemirror-collab";
import { ChoiceMenu } from "./ChoiceMenu";
import { RestoreStep } from "./history";

// Only store pending edits, scoped to the editing session and account. An old snapshot
// can never become a later writer's starting state or silently replace it.
export function Recovery({ editor, account, file }: { editor: Editor; account: string; file: string }) {
  const key = "inkwrite.pending/" + account + "/" + file;
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    // One slot per editing session. Confirmation removes only this session's
    // pending copy. Unreviewed copies from earlier visits stay independent.
    const slot = key + "/" + crypto.randomUUID();
    let timer: number | undefined;
    let cached = false;
    let unconfirmed = sendableSteps(editor.state);
    let pending = unconfirmed ? editor.state.doc : null;
    function save() {
      const detail: { tr?: Transaction } = {};
      if (!editor.isDestroyed) window.dispatchEvent(new CustomEvent("inkwrite:checkpoint", { detail }));
      const doc = detail.tr?.doc ?? pending;
      if (!doc) return;
      try {
        storage().setItem(slot, JSON.stringify(doc.toJSON()));
        cached = true;
      } catch {
        setError("Local recovery unavailable. Keep this tab open until saved.");
      }
    }
    function onChange(event: { transaction: Transaction }) {
      if (editor.isDestroyed) return;
      const tr = event.transaction;
      const count = tr.getMeta("rebased") as number | undefined;
      if (count && unconfirmed) {
        // Collab rolls back pending steps in reverse order and mirrors each
        // one it successfully reapplies. An unmatched rollback lost that edit.
        let lost = false;
        for (let i = 0; i < count; i++) {
          if (tr.mapping.getMirror(i) !== undefined) continue;
          if (unconfirmed.steps[unconfirmed.steps.length - 1 - i] instanceof RestoreStep) {
            window.dispatchEvent(
              new CustomEvent("inkwrite:notice", {
                detail:
                  "Restore cancelled because someone edited the document. Review the latest version and try again.",
              }),
            );
          } else lost = true;
        }
        if (lost) {
          const copy = key + "/" + crypto.randomUUID();
          try {
            storage().setItem(copy, JSON.stringify(tr.before.toJSON()));
            window.dispatchEvent(new CustomEvent("inkwrite:draft", { detail: copy }));
          } catch {
            setError("Some edits couldn’t be merged or saved locally.");
          }
        }
      }
      unconfirmed = sendableSteps(editor.state);
      pending = unconfirmed ? editor.state.doc : null;
      if (pending) {
        timer ??= window.setTimeout(() => {
          timer = undefined;
          save();
        }, 160);
      } else if (cached) {
        try {
          storage().removeItem(slot);
          cached = false;
        } catch {
          /* Keep a redundant draft on failure. */
        }
      }
    }
    const hide = () => {
      if (document.hidden) save();
    };
    editor.on("transaction", onChange);
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", hide);
    return () => {
      // Layout cleanup runs before the child editor can discard its view.
      save();
      window.clearTimeout(timer);
      editor.off("transaction", onChange);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [key, editor]);
  return error ? (
    <div role="status" className="save-error">
      {error}
    </div>
  ) : null;
}

function storage(): Storage {
  try {
    return localStorage;
  } catch {
    return sessionStorage;
  }
}

function readDraft(key: string) {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function plain(node: JSONContent): string {
  return (
    node.text ??
    node.content?.map(plain).join(node.type === "doc" ? "\n" : "") ??
    (node.type === "paragraph" ? "" : "[Block]")
  );
}

export function Drafts({ account, file }: { account: string; file: string }) {
  const prefix = "inkwrite.pending/" + account + "/" + file;
  const [selected, select] = useState("");
  const [drafts, setDrafts] = useState<string[]>([]);
  const preview = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    function conflict(event: Event) {
      const copy = (event as CustomEvent<string>).detail;
      if (!copy.startsWith(prefix + "/")) return;
      setDrafts((previous) => [copy, ...previous.filter((k) => k !== copy)]);
      select(copy);
    }
    window.addEventListener("inkwrite:draft", conflict);
    try {
      setDrafts(Object.keys(storage()).filter((k) => k === prefix || k.startsWith(prefix + "/")));
    } catch {
      /* Storage disabled */
    }
    return () => window.removeEventListener("inkwrite:draft", conflict);
  }, [prefix]);
  const key = drafts.includes(selected) ? selected : drafts[0];
  if (!key) return null;
  const json = readDraft(key);
  if (!json) return null;
  let text: string;
  try {
    text = plain(JSON.parse(json));
  } catch {
    text = "Download a copy to review this draft.";
  }
  return (
    <div className="conflict">
      This device has a draft with unsynced edits.
      <button onClick={() => preview.current?.showModal()}>Review draft</button>
      <dialog ref={preview} className="cloud-share" aria-label="Recovery draft">
        <h2>Earlier draft</h2>
        {drafts.length > 1 && (
          <ChoiceMenu
            container={preview}
            value={key}
            label="Recovery copy"
            choose={select}
            items={drafts.map((key, i) => ({ key, label: "Draft " + (i + 1) + " of " + drafts.length }))}
          />
        )}
        <p>Copy text from this draft or download it with formatting.</p>
        <article
          style={{
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            textAlign: "left",
            maxHeight: "55vh",
            overflow: "auto",
          }}
        >
          {text}
        </article>
        <footer>
          <button className="cloud-button" onClick={() => preview.current?.close()}>
            Keep draft
          </button>
          <button
            className="cloud-button"
            onClick={() => {
              const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
              const a = document.createElement("a");
              a.href = url;
              a.download = "inkwrite-recovery.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            Save JSON
          </button>
          <button
            className="cloud-button"
            onClick={() => {
              storage().removeItem(key);
              preview.current?.close();
              setDrafts(drafts.filter((item) => item !== key));
            }}
          >
            Discard draft
          </button>
        </footer>
      </dialog>
    </div>
  );
}
