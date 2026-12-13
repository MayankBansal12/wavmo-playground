import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Editor, JSONContent } from "@tiptap/react";
import { ArrowUp, ArrowUpRight, Check, Copy, FileText, Sparkles, WandSparkles, ListTree, Lightbulb, PenLine, Paperclip, Quote, Square, X } from "lucide-react";
import { docKey, load, save } from "./store";
import { countWords } from "./Outline";
import { MathText } from "./MathText";
import { plainText } from "./VersionHistory";

type Turn = { prompt:string; reply:string; attachment?:string };
type Passage = {text:string; preview?:string; math?:string[]; words?:number};
type Attachment = Passage & {label:string};
type Thread = { id:string; turns:Turn[]; draft:string; context?:Attachment };

// Only real formula nodes are typeset. Literal dollar amounts stay text.
// Keep the exact source separate from the short, human-readable quote.
function passageFor(read:(math?:string[])=>string,words?:number):Passage {
  const math:string[]=[];
  const preview=read(math);
  if(!math.length) return {text:preview,words};
  return {text:read(),preview:preview.slice(0,600),math:math.slice(0,24),words};
}
function selectedPassage(editor:Editor) {
  const {doc,selection:{from,to}}=editor.state;
  if(from===to) return {text:""};
  return passageFor(math=>doc.textBetween(from,to,"\n",leaf=>plainText(leaf.toJSON(),math)),
    countWords(doc.cut(from,to)));
}

// This check runs locally. Keep positions in ProseMirror coordinates so
// jumping to a phrase also works with marks, inline math and nested lists.
function readThrough(editor:Editor|null) {
  let found:{message:string; excerpt:string; from:number; to:number}|undefined;
  editor?.state.doc.descendants((node,pos)=>{
    if(!node.isTextblock) return;
    if(node.type.name!=="paragraph") return false;
    const line=node.textBetween(0,node.content.size,""," ");
    const repeated=/\b([a-z]{2,})\s+\1\b/i.exec(line);
    if(repeated && found?.message!=="Repeated word") {
      found={message:"Repeated word",excerpt:line.slice(Math.max(0,repeated.index-26),repeated.index+repeated[0].length+25),
        from:pos+1+repeated.index,to:pos+1+repeated.index+repeated[0].length};
    }
    if(!found) for(const match of line.matchAll(/[^.!?]+[.!?]?/g)){
      const count=match[0].trim().split(/\s+/).length;
      if(count<32) continue;
      found={message:count+" words in one sentence",excerpt:match[0].trim(),from:pos+1+match.index,to:pos+1+match.index+match[0].length};
      break;
    }
    return false;
  });
  return found;
}
type Props = { ask:number; fileId:string; title:string; instance:React.RefObject<Editor|null>; doc:JSONContent; close:()=>void; library:boolean; focusInput:boolean };

export function Chat({ask,fileId,title,instance,doc,close,library,focusInput}:Props) {
  const key = docKey(fileId,"chat");
  const [thread,setThread] = useState<Thread>();
  const [pending,wait] = useState<Turn>();
  const [error,fail] = useState("");
  const [saveError,warn] = useState(false);
  const attachment = thread?.context;
  const reading = useMemo(()=>readThrough(instance.current),[doc,instance,!!thread]);
  const [selected,select] = useState<Passage>({text:""});
  const selection=selected.text;
  const documentText=useMemo(()=>{
    const root=instance.current?.state.doc;
    return passageFor(math=>plainText(doc,math),root && countWords(root));
  },[doc,instance,!!thread]);
  const [copied,copy] = useState(-1);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const active = useRef<AbortController|null>(null);
  useEffect(()=>{
    let mounted = true;
    load<Thread>(key).then(saved=>{
      if (!mounted) return;
      setThread(saved ?? {id:crypto.randomUUID(),turns:[],draft:""});
    }).catch(()=>fail("Couldn’t open this document’s assistant."));
    return ()=>{ mounted=false; active.current?.abort(); };
  },[key]);
  useEffect(()=>{
    const editor = instance.current;
    if (!editor || library) { select({text:""}); return; }
    const update = () => {
      select(selectedPassage(editor));
    };
    update();
    editor.on("selectionUpdate",update);
    return ()=>{editor.off("selectionUpdate",update);};
  },[instance,library,!!thread]);
  useEffect(()=>{
    const scroll = end.current;
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  },[thread?.turns,pending,error]);
  const initial = useRef(true);
  const lastAsk = useRef(0);
  useEffect(()=>{
    if(!thread || pending) return;
    if(!initial.current && lastAsk.current===ask) return;
    const editor=instance.current;
    if(!editor) return;
    const snapshot=selectedPassage(editor);
    const explicit=lastAsk.current!==ask;
    lastAsk.current=ask;
    initial.current=false;
    if(snapshot.text && (explicit || (!thread.draft && !thread.context))) {
      persist({...thread,context:{label:"Selected text",...snapshot}});
    }
    if(explicit) input.current?.focus({preventScroll:true});
  },[thread,ask,instance,pending]);
  const ready = !!thread;
  useEffect(()=>{
    if (ready && focusInput) input.current?.focus({preventScroll:true});
  },[ready,focusInput]);
  useLayoutEffect(()=>{
    const el = panel.current!;
    const desk = el.parentElement!;
    const mobile = matchMedia("(max-width:900px)");
    const viewport = visualViewport;
    const size = () => {
      const main = desk.querySelectorAll<HTMLElement>(".library,.desk-main");
      main.forEach(node => node.inert = mobile.matches);
      if (mobile.matches && viewport) {
        el.style.top = viewport.offsetTop + 8 + "px";
        el.style.height = viewport.height - 16 + "px";
      } else {
        el.style.removeProperty("height");
        el.style.removeProperty("top");
      }
    };
    size();
    mobile.addEventListener("change",size);
    viewport?.addEventListener("resize",size);
    viewport?.addEventListener("scroll",size);
    return ()=>{
      desk.querySelectorAll<HTMLElement>(".library,.desk-main").forEach(node => node.inert=false);
      mobile.removeEventListener("change",size);
      viewport?.removeEventListener("resize",size);
      viewport?.removeEventListener("scroll",size);
    };
  },[library]);
  useEffect(()=>{
    const esc = (e:KeyboardEvent) => {
      if (e.key==="Escape" && !e.defaultPrevented && !e.isComposing &&
          (matchMedia("(max-width:900px)").matches || (e.target as Element).closest?.(".desk-chat"))) {
        e.preventDefault(); close();
      }
    };
    window.addEventListener("keydown",esc);
    return ()=>window.removeEventListener("keydown",esc);
  },[close]);

  function persist(next:Thread) {
    setThread(next);
    save(key,next).then(()=>warn(false),()=>warn(true));
  }
  function draft(text:string,context=attachment) {
    if (!thread) return;
    persist({...thread,draft:text,context});
    fail("");
  }
  // Lock the scope at attachment time. A collapsed selection must never
  // silently expand a passage request to include the whole document.
  const context = () => selection ? {label:"Selected text",...selected} : {label:title,...documentText};
  const send = async () => {
    const prompt = thread?.draft.trim();
    if (!thread || !prompt || active.current) return;
    const controller = new AbortController();
    active.current=controller;
    const turn = {prompt,reply:"",attachment:attachment?.label};
    wait(turn);
    fail("");
    try {
      const response = await fetch((process.env.NEXT_PUBLIC_API_URL || "")+"/api/chat",{
        method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json"},
        body:JSON.stringify({userPrompt:prompt, sessionId:thread.id, currentDocument:attachment?.text}),
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        fail(response.status===429 ? "Assistant limit reached. Try again later." : "AI is offline. Your prompt is saved here.");
        return;
      }
      const result = await response.json();
      if (controller.signal.aborted) return;
      const reply = result.data?.finalDocument || result.finalDocument || result.state?.draft || result.state?.review?.suggested_improvements?.join("\n");
      if (typeof reply!=="string" || !reply.trim()) throw new Error();
      persist({...thread,turns:[...thread.turns,{...turn,reply}],draft:"",context:undefined});
    } catch {
      if (!controller.signal.aborted) fail("AI is offline. Your prompt is saved here.");
    } finally { active.current=null; wait(undefined); }
  };
  // Once attached, the excerpt and suggestions follow the saved snapshot,
  // even if the writer moves the caret to a different paragraph.
  const passage = attachment ? attachment.label==="Selected text" : !!selection;
  const replacement = attachment && selection && selection!==attachment.text;
  const scope=attachment ?? (selection ? selected : documentText);
  const words = scope.words ?? scope.text.trim().match(/\S+/g)?.length ?? 0;
  const ideas = passage ? [
    [PenLine,"Tighten this passage","Make this passage more concise. Preserve the meaning and my voice."],
    [Lightbulb,"Check the reasoning","What assumptions have I left unexplained here?"],
  ] as const : words ? [
    [ListTree,"Trace the argument","Outline my main points in order. Where would a reader lose the thread?"],
    [WandSparkles,"Find a stronger opening","Suggest two openings grounded in details from this draft. Keep my voice."],
  ] as const : [
    [Lightbulb,"Talk through an idea","Ask me one question at a time to develop this idea — "],
    [ListTree,"Sketch an outline","Help me outline a piece about "],
  ] as const;
  return <>
    <button className="chat-scrim" aria-label="Dismiss assistant" onClick={close} tabIndex={-1}/>
    <aside ref={panel} className="desk-chat" aria-label="AI assistant">
      <header><Sparkles size={17}/>AI assistant
        <button className="bare-icon" title="Close assistant" onClick={close}><X size={17}/></button>
      </header>
      <div className="chat-thread" ref={end}>
        {thread && !thread.turns.length && !pending && <div className="chat-welcome">
          {!attachment && <div className="context-paper">
            <small>{selection ? "Selected passage" : "Current document"}{words>0 && " · "+words+(words===1?" word":" words")}</small>
            <h2>{selection ? <>“<MathText text={selected.preview ?? selection} math={selected.math}/>”</> : title}</h2>
            {!selection && !words && <p>Start with a thought here or write the first line on the page.</p>}
            {!selection && reading && <button className="local-check" onClick={()=>{
              const editor=instance.current;
              if(!editor) return;
              editor.chain().focus().setTextSelection({from:reading.from,to:reading.to}).scrollIntoView().run();
              if(innerWidth<=900) close();
            }}>
              <strong>{reading.message}<ArrowUpRight size={14}/></strong>
              <span>{reading.excerpt}</span>
            </button>}
          </div>}
          <small>{words?"Ask about "+(passage?"this passage":"this draft"):"Get started"}</small>
          {ideas.map(([Icon,label,prompt])=>
            <button key={label} onClick={()=>{
              draft(thread.draft.trim() ? thread.draft.trimEnd()+"\n"+prompt : prompt,attachment ?? (words ? context() : undefined));
              input.current?.focus();
            }}><Icon size={16}/>{label}<ArrowUpRight size={14}/></button>)}
        </div>}
        {thread && [...thread.turns,...(pending?[pending]:[])].map((turn,i)=>
          <div className="chat-turn" key={i}>
            <div className="question">{turn.attachment && <small><Paperclip size={12}/>{turn.attachment}</small>}{turn.prompt}</div>
            <div className="reply">{turn.reply || <span role="status">Thinking…</span>}</div>
            {turn.reply && <button className="bare-icon" title="Copy response" onClick={async()=>{
              try { await navigator.clipboard.writeText(turn.reply);copy(i);setTimeout(()=>copy(-1),1700); }
              catch {fail("Select the response to copy it.");}
            }}>{copied===i?<Check size={14}/>:<Copy size={14}/>}</button>}
          </div>)}
      </div>
      {saveError && <p role="alert">Couldn’t save chat in this browser.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="chat-compose">
        {attachment && <div className="attached-paper">
          <div>
            <span>{passage ? "Attached passage" : "Attached document"} · {words.toLocaleString()} {words===1?"word":"words"}</span>
            {replacement && <button disabled={!!pending} onClick={()=>{ draft(thread!.draft,context()); input.current?.focus(); }}>Use new selection</button>}
          </div>
          <blockquote><MathText text={attachment.preview ?? attachment.text} math={attachment.math}/></blockquote>
        </div>}
        <textarea ref={input} rows={2} placeholder={passage?"Ask about this passage…":"Ask the assistant…"} data-gramm="false" aria-label="Message" disabled={!thread}
          readOnly={!!pending} value={pending ? "" : thread?.draft||""} onChange={e=>draft(e.target.value)}
          onKeyDown={e=>{if (e.key==="Enter" && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault(); void send();}}}/>
        <div>
          <button className="context-chip" disabled={!!pending || (!scope.text.trim() && !attachment)} aria-pressed={!!attachment}
            title={attachment?"Remove context":selection?"Attach selected text":"Attach current document text"}
            onClick={()=>{if(thread) persist({...thread,context:attachment?undefined:context()});}}>
            {attachment ? attachment.label==="Selected text" ? <Quote size={14}/> : <FileText size={14}/> : <Paperclip size={14}/>}
            <span>{attachment ? attachment.label : selection ? "Attach selection" : "Attach document"}</span>
            {attachment && <X size={12}/>}
          </button>
          {pending ? <button className="send" title="Stop response" onClick={()=>active.current?.abort()}><Square size={13} fill="currentColor"/></button>
            : <button className="send" title="Send message" disabled={!thread?.draft.trim()} onClick={send}><ArrowUp size={18}/></button>}
        </div>
      </div>
    </aside>
  </>;
}
