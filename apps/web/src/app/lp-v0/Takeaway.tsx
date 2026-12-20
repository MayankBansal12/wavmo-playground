import { useEffect, useRef, useState } from "react";
import type { Editor as Instance, JSONContent } from "@tiptap/react";
import { Editor } from "@/editor/Editor";
import { Arrow } from "./Wordmark";
import { navigating } from "./navigation";
import player from "./player.module.css";
import styles from "./turn.module.css";

const key = "wavmo.lp-v4.draft";
const noop = () => {};
function initialDraft(early:string): {doc:JSONContent;head:number;scroll:number} {
  if(early) {
    const lines=early.split("\n");
    const content=lines.map(text=>({type:"paragraph",content:text?[{type:"text",text}]:[]}));
    return {doc:{type:"doc",content},head:early.length+lines.length,scroll:0};
  }
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) || "null");
    if (draft?.doc?.type === "doc") return draft;
  } catch {}
  return {doc:{type:"doc",content:[{type:"paragraph"}]},head:1,scroll:0};
}

export default function Takeaway({early,focused}:{early:string;focused:boolean}) {
  const instance = useRef<Instance | null>(null);
  const [draft] = useState(()=>initialDraft(early));
  const [busy,setBusy] = useState(false);

  useEffect(()=>{
    let tick = 0;
    function focus() {
      const editor = instance.current;
      if (!editor || editor.isDestroyed) {
        tick = requestAnimationFrame(focus);
        return;
      }
      // ProseMirror focuses with preventScroll and syncs the selection.
      editor.view.focus();
    }
    function typeDuringScroll(event:InputEvent) {
      const editor=instance.current;
      if(!navigating() || !editor || editor.isDestroyed || !event.cancelable ||
         event.isComposing || event.inputType!=="insertText" || !event.data)return;
      const {view}=editor;
      if(event.target!==view.dom)return;
      // Native insertion would scroll the caret into view and cancel the
      // smooth jump. Use the same input rules without requesting a scroll.
      event.preventDefault();
      const {from,to}=view.state.selection;
      const text=event.data;
      const insert=()=>view.state.tr.insertText(text,from,to);
      if(!view.someProp("handleTextInput",fn=>fn(view,from,to,text,insert)))view.dispatch(insert());
    }
    const target = document.getElementById("your-turn")!;
    target.addEventListener("take-pen",focus);
    target.addEventListener("beforeinput",typeDuringScroll,true);
    if(early)try { sessionStorage.setItem(key,JSON.stringify(draft)); } catch {}
    if (focused || location.hash==="#your-turn") focus();
    return ()=>{
      cancelAnimationFrame(tick);
      target.removeEventListener("take-pen",focus);
      target.removeEventListener("beforeinput",typeDuringScroll,true);
    };
  },[focused,early,draft]);

  function preserve(doc:JSONContent) {
    const head = instance.current?.state.selection.head ?? 1;
    const scroll = instance.current?.view.dom.closest(".write-pane")?.scrollTop ?? 0;
    sessionStorage.setItem(key,JSON.stringify({doc,head,scroll}));
  }
  async function open() {
    const editor = instance.current;
    if (!editor || busy) return;
    setBusy(true);
    try {
      const doc = editor.getJSON();
      preserve(doc);
      const {createFile} = await import("@/editor/store");
      const id = await createFile(doc);
      sessionStorage.setItem("wavmo.current",id);
      window.location.assign("/playground");
    } catch {
      setBusy(false);
      window.alert("Wavmo couldn't save this document. Check that browser storage is enabled and try again.");
    }
  }
  return <>
    <div className={player.sheet}>
      <div className="app">
        <Editor instance={instance} initial={draft.doc} resumeAt={draft} active
          onChange={doc=>{try {preserve(doc)} catch {}}} pinned={false} focus={false}
          outline={false} closeOutline={noop} search={false} closeSearch={noop} find={noop} showSample={noop}/>
      </div>
    </div>
    <button className={styles.open} disabled={busy} onClick={open}>open in wavmo <Arrow /></button>
  </>;
}
