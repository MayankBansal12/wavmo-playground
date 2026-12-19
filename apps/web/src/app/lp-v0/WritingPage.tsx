import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { renderMath } from "@/editor/render";
import type { Editor as Instance, JSONContent } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { Editor } from "@/editor/Editor";
import { filterItems } from "@/editor/slash";
import { FileCode2, PenTool } from "lucide-react";
import styles from "./player.module.css";
import type { Frame } from "./recording";

const start = { head: 1, scroll: 0 };
const blank = { type: "doc", content: [{ type: "paragraph" }] };
const noop = () => {};

function show(editor: Instance, frame: Frame) {
  const { view } = editor;
  const doc = editor.schema.nodeFromJSON(frame.doc);
  function replace(next: typeof doc) {
    const old = editor.state.doc;
    // Keep completed node views mounted while the writer adds to the last line.
    let offset = 0, index = 0;
    while (index < old.childCount && index < next.childCount && old.child(index).eq(next.child(index))) {
      offset += old.child(index++).nodeSize;
    }
    const tr = editor.state.tr.replaceWith(offset, old.content.size, next.content.cut(offset));
    tr.setSelection(TextSelection.atEnd(tr.doc));
    view.dispatch(tr.setMeta("addToHistory", false).setMeta("preventUpdate", true));
  }
  const editing = !!view.dom.querySelector(".math-editor");
  const maths = doc.content.content.some(node => node.type.name === "mathBlock");
  // A node view owns its source draft. A seek through the commit boundary
  // must discard that local draft before mounting the other view.
  if (maths && editing !== (frame.source !== undefined) && view.dom.querySelector(".math-block")) {
    flushSync(() => replace(editor.schema.nodeFromJSON(blank)));
  }
  const current = editor.state.doc;
  const trailingBlank = current.childCount === doc.childCount + 1 && current.content.size === doc.content.size + 2 &&
    current.lastChild?.type.name === "paragraph" && !current.lastChild.content.size;
  if (!current.eq(doc) && !(trailingBlank && current.content.cut(0,doc.content.size).eq(doc.content))) {
    flushSync(() => replace(doc));
  }
  if (frame.source !== undefined) {
    const input = view.dom.querySelector<HTMLTextAreaElement>(".math-editor textarea");
    if (!input) return false;
    if (frame.source !== input.value) {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(input, frame.source);
      flushSync(() => input.dispatchEvent(new InputEvent("input", { bubbles: true })));
    }
    const preview=view.dom.querySelector<HTMLElement>(".math-render")!;
    if(frame.valid && frame.valid!==frame.source) preview.innerHTML=renderMath(frame.valid,true,"html");
    input.setSelectionRange(frame.source.length, frame.source.length);
    input.parentElement!.style.setProperty("--cursor",frame.source.length+"ch");
  }
  return true;
}

export default function WritingPage({ frame, live, ready, interactive, restored, save, command }: {
  restored?:JSONContent; save:(doc:JSONContent)=>void; command?:string;
  frame: Frame; interactive: boolean; live: boolean; ready: () => void;
}) {
  const query=command?.slice(command.startsWith("html")?4:0);
  const instance = useRef<Instance | null>(null);
  const displayed = useRef<Frame | null>(null);
  useEffect(() => {
    let pending = 0;
    function render() {
      const editor = instance.current;
      if (!editor || editor.isDestroyed) {
        pending = requestAnimationFrame(render);
        return;
      }
      if (editor.isEditable) editor.setEditable(false, false);
      if (displayed.current !== frame) {
        if (!show(editor,restored?{...frame,doc:restored}:frame)) {
          pending = requestAnimationFrame(render);
          return;
        }
        displayed.current = frame;
      }
      if (!live && frame.mode === "selected" && CSS.highlights) {
        const passage = document.createRange();
        passage.selectNodeContents(editor.view.dom.querySelector("p")!);
        CSS.highlights.set("lamp-draft", new Highlight(passage));
      }
      if (live) {
        editor.setEditable(true, false);
        if(!restored && document.activeElement!==editor.view.dom.querySelector("iframe")) {
          const end = TextSelection.atEnd(editor.schema.nodeFromJSON(frame.doc));
          const selection = end instanceof TextSelection
            ? TextSelection.create(editor.state.doc, end.head)
            : TextSelection.atEnd(editor.state.doc);
          editor.view.dispatch(editor.state.tr.setSelection(selection));
          editor.view.focus();
        }
      }
      ready();
    }
    queueMicrotask(() => { if (pending !== -1) render(); });
    return () => {
      cancelAnimationFrame(pending);
      pending = -1;
      if (frame.mode === "selected") CSS.highlights?.delete("lamp-draft");
    };
  }, [frame, live, ready, restored]);

  return (
    <div className="app" inert={!live && !interactive}>
      <Editor instance={instance} initial={blank} onChange={live ? save : noop} resumeAt={start} active
        pinned={false} focus={false} outline={false} closeOutline={noop}
        search={false} closeSearch={noop} find={noop} showSample={noop} />
      {!live && command && <div className={styles.command} data-html={command.startsWith("html")}>
        <span>{query}</span>
        {query?.length===3 && filterItems(query.slice(1)).slice(0,1).map(({title})=><div key={title}>
          {title==="Drawing"?<PenTool size={17}/>:<FileCode2 size={17}/>} {title}
        </div>)}
      </div>}
    </div>
  );
}
