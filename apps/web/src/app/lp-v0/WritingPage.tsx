import { useEffect, useRef } from "react";
import type { Editor as Instance, JSONContent } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { Editor } from "@/editor/Editor";
import { slashFirst } from "./draft";

const start = { head: 1, scroll: 0 };
const noop = () => {};

export default function WritingPage({ doc, live, ready, interactive, restored, save, liveDoc, onEditor }: {
  restored?:JSONContent; save:(doc:JSONContent)=>void;
  doc: JSONContent; interactive:boolean; live:boolean; ready:()=>void;
  /** What the page becomes on "try it", if not the film's last frame (round 11). */
  liveDoc?: JSONContent;
  onEditor?: (editor: Instance) => void;
}) {
  const instance = useRef<Instance | null>(null);
  const swapped = useRef(false);
  useEffect(() => {
    let pending = 0;
    function connect() {
      const editor = instance.current;
      if (!editor || editor.isDestroyed) {
        pending = requestAnimationFrame(connect);
        return;
      }
      editor.setEditable(live, false);
      // Not undoable: undo starts from the page as it was handed over.
      if (live && liveDoc && !restored && !swapped.current) {
        swapped.current = true;
        editor.chain().setMeta("addToHistory", false).setContent(liveDoc, { emitUpdate: false }).run();
        save(editor.getJSON());
      }
      // Only once live, so the decision starts from the page "try it" made.
      if (live) onEditor?.(editor);
      if (live && !restored && document.activeElement!==editor.view.dom.querySelector("iframe")) {
        const selection = TextSelection.atEnd(editor.state.doc);
        editor.view.dispatch(editor.state.tr.setSelection(selection));
        editor.view.focus();
      }
      ready();
    }
    pending=requestAnimationFrame(connect);
    return () => cancelAnimationFrame(pending);
  }, [live, ready, restored, liveDoc, onEditor, save]);

  return (
    <div className="app" inert={!live && !interactive}>
      <Editor instance={instance} initial={restored ?? doc} onChange={live ? save : noop} resumeAt={start} active
        pinned={false} focus={false} outline={false} closeOutline={noop}
        search={false} closeSearch={noop} find={noop} showSample={noop} slashFirst={slashFirst} />
    </div>
  );
}
