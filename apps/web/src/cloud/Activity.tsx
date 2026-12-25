import type { Editor } from "@tiptap/core";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Face } from "./Avatar";
import { Versions } from "./Versions";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { OpenDocument } from "./Share";

type Props = { theme: string; file: OpenDocument; editor: Editor; close: () => void };
export function Activity(props: Props & { mode: "Comments" | "Version history" }) {
  return props.mode === "Comments" ? <Discussion {...props} /> : <Versions {...props} />;
}

function Discussion(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector("textarea")?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog className="cloud-share cloud-activity" ref={ref} aria-label="Comments" onCancel={props.close}>
      <header>
        <h2>Comments</h2>
        <button aria-label="Close" onClick={props.close}>
          <X size={18} />
        </button>
      </header>
      <Comments {...props} />
    </dialog>
  );
}

function Comments({ file, editor, close }: Props) {
  const threads = useQuery(api.activity.discussion, { id: file.id });
  const comment = useMutation(api.activity.comment);
  const resolve = useMutation(api.activity.resolve);
  const [reply, setReply] = useState<Id<"comments">>();
  const field = useRef<HTMLTextAreaElement>(null);
  const [bodyText, setBodyText] = useState("");
  const [resolved, toggle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [quote] = useState(() =>
    editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ").slice(0, 300),
  );
  const canWrite = file.permission !== "viewer";
  const roots = threads?.filter((t) => !t.parent && t.resolved === resolved);
  function jump(text: string) {
    let pos: number | undefined;
    editor.state.doc.descendants((node, at) => {
      if (pos !== undefined || !node.isText) return;
      const i = node.text!.indexOf(text);
      if (i >= 0) pos = at + i;
    });
    if (pos === undefined) return fail("The original passage changed or spans multiple blocks.");
    close();
    editor
      .chain()
      .focus()
      .setTextSelection({ from: pos, to: pos + text.length })
      .scrollIntoView()
      .run();
  }
  return (
    <>
      {(resolved || threads?.some((t) => !t.parent && t.resolved)) && (
        <button
          className="cloud-subtle"
          onClick={() => {
            toggle(!resolved);
            setReply(undefined);
          }}
        >
          {resolved ? "Show open comments" : "Show resolved"}
        </button>
      )}
      {roots?.length === 0 && (
        <p>
          {resolved
            ? "No resolved comments."
            : canWrite
              ? "Select text before commenting to include a passage."
              : "No comments yet."}
        </p>
      )}
      {roots?.map((root) => (
        <article key={root._id}>
          {root.quote && (
            <button className="cloud-quote" onClick={() => jump(root.quote)}>
              {root.quote}
            </button>
          )}
          {[root, ...(threads || []).filter((t) => t.parent === root._id)].map((t) => (
            <section key={t._id}>
              <Face name={t.name} avatar={t.avatar} size={24} /> <b>{t.name}</b>{" "}
              <time>
                {new Date(t._creationTime).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
              </time>
              <p>{t.body}</p>
            </section>
          ))}
          {canWrite && (
            <footer>
              {!resolved && (
                <button
                  className="cloud-button"
                  onClick={() => {
                    setReply(root._id);
                    field.current?.focus();
                  }}
                >
                  Reply
                </button>
              )}
              <button
                className="cloud-button"
                onClick={() =>
                  void resolve({ id: root._id, resolved: !resolved })
                    .then(() => setReply(undefined))
                    .catch(() => fail("Couldn’t update this discussion."))
                }
              >
                {resolved ? "Reopen" : "Resolve"}
              </button>
            </footer>
          )}
        </article>
      ))}
      {canWrite && !resolved && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const body = String(new FormData(form).get("body"));
            if (!body.trim()) return;
            setBusy(true);
            fail("");
            void comment({ id: file.id, quote: reply ? "" : quote, body, parent: reply })
              .then(() => {
                form.reset();
                setBodyText("");
                setReply(undefined);
              })
              .catch(() => fail("Couldn’t post. Check the comment and try again."))
              .finally(() => setBusy(false));
          }}
        >
          {reply ? (
            <button type="button" className="cloud-subtle" onClick={() => setReply(undefined)}>
              Replying to {threads?.find((t) => t._id === reply)?.name} · Cancel
            </button>
          ) : (
            quote && <blockquote>{quote}</blockquote>
          )}
          <textarea
            ref={field}
            name="body"
            value={bodyText}
            readOnly={busy}
            onChange={(e) => setBodyText(e.target.value)}
            required
            maxLength={2000}
            placeholder={reply ? "Write a reply" : "Add a comment"}
            aria-label="Comment"
          />
          <button disabled={busy || !bodyText.trim()} className="cloud-primary">
            Post
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
