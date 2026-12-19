import { useEffect, useRef } from "react";
import type { Editor as Instance, JSONContent } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { Editor } from "@/editor/Editor";

const start = { head: 1, scroll: 0 };
const noop = () => {};

export default function WritingPage({ doc, live, ready, interactive, restored, save }: {
  restored?:JSONContent; save:(doc:JSONContent)=>void;
  doc: JSONContent; interactive:boolean; live:boolean; ready:()=>void;
}) {
  const instance = useRef<Instance | null>(null);
  useEffect(() => {
    let pending = 0;
    function connect() {
      const editor = instance.current;
      if (!editor || editor.isDestroyed) {
        pending = requestAnimationFrame(connect);
        return;
      }
      editor.setEditable(live, false);
      if (live && !restored && document.activeElement!==editor.view.dom.querySelector("iframe")) {
        const selection = TextSelection.atEnd(editor.state.doc);
        editor.view.dispatch(editor.state.tr.setSelection(selection));
        editor.view.focus();
      }
      ready();
    }
    pending=requestAnimationFrame(connect);
    return () => cancelAnimationFrame(pending);
  }, [live, ready, restored]);

  return (
    <div className="app" inert={!live && !interactive}>
      <Editor instance={instance} initial={restored ?? doc} onChange={live ? save : noop} resumeAt={start} active
        pinned={false} focus={false} outline={false} closeOutline={noop}
        search={false} closeSearch={noop} find={noop} showSample={noop} />
    </div>
  );
}
