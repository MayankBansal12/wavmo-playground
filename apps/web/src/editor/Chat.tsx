import { Ink } from "@/components/Ink";
import limits from "../../../../packages/config/assistant.json";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cellLabel,cellRange,sharedTable,tableText } from "./tablePlan";
import { createPortal } from "react-dom";
import { proposedText, rebaseProposal, decide, fingerprint, isBlank, SavedDiff, prepareProposal, prepareReview, ReviewBar, spansFor, type Source, type Proposal, type Review } from "./Review";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Editor, JSONContent } from "@tiptap/react";
import { Table2, ArrowUp, ArrowUpRight, Check, Copy, FileText, WandSparkles, ChevronDown, ListTree, Lightbulb, Workflow, PenLine, Eye, Quote, Square, X, BookOpen, History, MapPin, RotateCcw, TextCursorInput } from "lucide-react";
import { docKey, load, saveChat } from "./store";
import { countWords } from "./Outline";
import { MathText } from "./MathText";
import { plainText } from "./VersionHistory";

import { documentMap, operationText } from "./documentMap";
import { operations } from "../../../server/src/structured";
import { BlockError, hasInlineMath } from "./draftBlocks";
import {ChatOptions} from "./ChatOptions";
import {cursorContext, draftLimits, fresh, historyScope, restoreThread, noteRange, readReply, recent, refining, pendingProposal, scopeKey as contextKey,
  type Note, type Attachment, type Passage, type Thread, type Turn} from "./conversation";
import { sharedVisuals, upload, type Snapshot, type AttachedImage } from "./vision";
import { AttachMenu, SnapshotChip } from "./Snapshot";
import "./conversation.css";

const passageIdeas = [
  [PenLine,"Tighten this passage","Make this passage more concise. Preserve the meaning and my voice."],
  [WandSparkles,"Proofread","Proofread this passage for grammar, spelling and punctuation. Keep my voice."],
  [Workflow,"Visualize this passage","Draw a diagram of this passage. Keep the original text and add the diagram below."],
  [ListTree,"Turn into a checklist","Turn this passage into a checklist in place."],
  [Table2,"Turn into a table","Convert this passage into an editable table in place. Keep the facts and leave missing entries blank."],
  [Lightbulb,"Check the reasoning","What assumptions have I left unexplained here?"],
] as const;
const tableIdeas = [
  [Table2,"Format this table","Format this table for easy reading. Keep the data unchanged, right-align numeric columns and use striped rows with horizontal borders."],
  [Lightbulb,"Summarize the data","What stands out in this table? Answer briefly in chat."],
] as const;
const draftIdeas = [
  [PenLine,"Tighten this draft","Make this draft more concise. Preserve the meaning and my voice."],
  [WandSparkles,"Proofread","Proofread this draft for grammar, spelling and punctuation. Keep my voice."],
  [ListTree,"Trace the argument","Outline my main points in order. Where would a reader lose the thread?"],
  [Workflow,"Draw a diagram","Draw a diagram summarizing the main relationships in this document."],
  [Lightbulb,"Review this draft","Review this draft. What works and what needs improvement? Give feedback only."],
] as const;
const startIdeas = [
  [PenLine,"Write a first draft","Write a first draft about "],
  [Lightbulb,"Talk through an idea","Ask me one question at a time to develop this idea — "],
  [ListTree,"Sketch an outline","Help me outline a piece about "],
  [Workflow,"Draw a diagram","Draw a diagram of "],
] as const;

function Waiting({progress}:{progress:string}) {
  const [seconds,elapsed]=useState(0);
  useEffect(()=>{
    const start=Date.now();
    const timer=setInterval(()=>elapsed(Math.floor((Date.now()-start)/1000)),1000);
    return ()=>clearInterval(timer);
  },[]);
  return <><span role="status">{progress||"Ink is thinking…"}</span>{seconds>=5 && <small aria-hidden="true"> · {seconds}s</small>}</>;
}

// Offer substantial, reusable writing without asking the model to
// classify outlines. Short answers and clarifying questions stay in chat.
function canAddAnswer(turn:Turn) {
  if(turn.kind!=="answer" || turn.options || turn.proposal) return false;
  const text=turn.reply.trim();
  return (text.includes("\n") || text.length>=100) && !/[?？]$/.test(text);
}

const topicHints = ["What would you like to write about?", "What’s your idea?", "What would you like to outline?", "What should the diagram show?"];

// Only real formula nodes are typeset. Literal dollar amounts stay text.
// Keep the exact source separate from the short, human-readable quote.
function passageFor(read:(math?:string[])=>string,words?:number):Passage {
  const math:string[]=[];
  const preview=read(math);
  if(!math.length) return {text:preview,words};
  return {text:read(),preview:preview.slice(0,600),math:math.slice(0,24),words};
}
function selectedPassage(editor:Editor,version:string,range?:Pick<Source,"from"|"to"|"cells">):Passage {
  const {doc,selection}=editor.state;
  const {from,to,cells}=range??cellRange(selection)??{from:selection.from,to:selection.to,cells:undefined};
  if(cells) {
    const table=doc.nodeAt(from)!;
    const whole=cells.top===0 && cells.left===0 && cells.bottom===table.childCount && cells.right===table.child(0).childCount;
    try {
      const text=tableText(sharedTable(table,cells).rows);
      return {text:text.trim()?text:"[Empty cells]",source:{version,from,to,cells:whole?undefined:cells,scope:crypto.randomUUID()}};
    } catch {return {text:"[Merged cells]",source:{version,from,to,cells,scope:crypto.randomUUID()}};}
  }
  if(from===to) return {text:""};
  return {source:{version,from,to,scope:crypto.randomUUID()},...passageFor(math=>doc.textBetween(from,to,"\n",leaf=>plainText(leaf.toJSON(),math)),
    countWords(doc.cut(from,to)))};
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
type Props = { image?:AttachedImage; setImage:(value?:AttachedImage)=>void; version:()=>string; reviewSlot:React.RefObject<HTMLDivElement|null>; ask:number; fileId:string; title:string; instance:React.RefObject<Editor|null>; doc:JSONContent; close:()=>void; library:boolean; focusInput:boolean; notify:(message:string)=>void };

type ActiveReview=Review & {
  turn:number; applied:boolean; authorizedScope?:string;
  decision?:{previous:ActiveReview; turn:Turn; index:number; accepted:boolean; target?:Attachment};
};
export function Chat({image,setImage,version,reviewSlot,ask,fileId,title,instance,doc,close,library,focusInput,notify}:Props) {
  const key = docKey(fileId,"chat");
  const [thread,setThread] = useState<Thread>();
  const [review,showReview] = useState<ActiveReview>();
  // One live suggestion can follow the writer's typing. Keep the immutable
  // source on this device only, never in chat storage or the model request.
  const deferred=useRef<Pick<Review,"doc"|"proposal">|undefined>(undefined);
  const [verified,setVerified]=useState<{doc:Review["doc"];hash:string}>();
  const lastAcceptance=useRef<{chat:string; index:number; doc:Review["doc"]; target?:Attachment;
    decisions:string[]; scope:string; partial:boolean} | undefined>(undefined);
  const [options,openOptions]=useState<"chats"|"reference">();
  const [mobileChat,openMobile]=useState(false);
  const [progress,report]=useState("");
  const [pending,wait] = useState<Turn>();
  const [error,fail] = useState("");
  const [conflict,setConflict]=useState(false);
  const revision=useRef<string|undefined>(undefined);
  const [saveError,warn] = useState(false);
  const [offer,setOffer]=useState(false);
  // Screenshots stay in memory. A removed snapshot also detaches its chat history.
  const [capturing,capture]=useState(false);
  const visual=image && image.chat===thread?.id?image:undefined;
  const scopeKey=(context?:Attachment,reference?:Thread["reference"])=>contextKey(context,reference,visual?.id);
  useEffect(()=>{if(thread && image && !visual) setImage(undefined);},[thread?.id,image,visual,setImage]);
  async function attachImage(result:Promise<Snapshot>) {
    if(!thread) return;
    setOffer(false);
    fail("");
    if(!thread.revision) persist(thread); // Keep the empty chat ID when the panel reopens.
    capture(true);
    try {
      const snapshot=await result;
      if(!panel.current) return;
      setImage({...snapshot,id:crypto.randomUUID(),chat:thread.id});
      input.current?.focus();
    } catch(error) {
      if(!(error instanceof DOMException && error.name==="NotAllowedError"))
        fail(error instanceof BlockError?error.message:"Couldn’t attach this image. Try pasting a screenshot.");
    } finally { capture(false); }
  }
  const pinned=thread?.context;
  const starterIndex=pinned?.cursor?undefined:thread?.starter;
  const starter=starterIndex===undefined || review?undefined:startIdeas[starterIndex];
  const reading = useMemo(()=>readThrough(instance.current),[doc,instance,!!thread]);
  const [selected,select] = useState<Passage>({text:""});
  const selection=selected.text;
  const documentText=useMemo(()=>{
    const root=instance.current?.state.doc;
    return passageFor(math=>plainText(doc,math),root && countWords(root));
  },[doc,instance,!!thread]);
  const [copied,copy] = useState(-1);
  // Follow the current file only when the writer attached the whole file.
  // A selection or insertion point never expands to document scope.
  const changed=!!pinned && pinned.source?.version!==version();
  const root=instance.current?.state.doc;
  // Map pinned passages only through transactions wholly outside their
  // boundaries. Never search for a same-sounding phrase elsewhere.
  const tracked=useRef<{doc:Review["doc"];target:Attachment}|undefined>(undefined);
  useLayoutEffect(()=>{
    const editor=instance.current;
    if(!editor || !pinned?.passage || pinned.generated || !pinned.source?.scope || review) {
      tracked.current=undefined;
      return;
    }
    if(pinned.source.version===version()) tracked.current={doc:editor.state.doc,target:pinned};
    const move=({transaction:tr}:{transaction:import("@tiptap/pm/state").Transaction})=>{
      if(!tr.docChanged) return;
      const last=tracked.current;
      tracked.current=undefined;
      if(!last || tr.before!==last.doc || !last.target.source) return;
      const source=last.target.source;
      const from=tr.mapping.map(source.from,1),to=tr.mapping.map(source.to,-1);
      if(from>=to || !tr.before.slice(source.from,source.to).eq(tr.doc.slice(from,to))) return;
      tracked.current={doc:tr.doc,target:{...last.target,source:{...source,from,to}}};
    };
    editor.on("transaction",move);
    return ()=>{editor.off("transaction",move);};
  },[pinned,review,instance]);
  const mapped=tracked.current;
  const attachment:Attachment|undefined=changed && pinned.passage===false && !pinned.cursor &&
    pinned.source?.scope && root ?
    {...documentText,label:title,passage:false,source:{...pinned.source,version:version(),from:0,to:root.content.size}} :
    changed && mapped && mapped.doc===root && mapped.target.source?.scope && mapped.target.source.scope===pinned.source?.scope ?
    {...mapped.target,source:{...mapped.target.source,version:version()}}:pinned;
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const active = useRef<AbortController|null>(null);
  useEffect(()=>{
    let mounted = true;
    load<Thread>(key).then(saved=>{
      if (!mounted) return;
      revision.current=saved?.revision;
      setThread(saved?restoreThread(saved):fresh());
    }).catch(()=>fail("Couldn’t open this document’s assistant."));
    return ()=>{ mounted=false; active.current?.abort(); };
  },[key]);
  useEffect(()=>{
    const editor = instance.current;
    if (!editor || library) { select({text:""}); return; }
    const update = () => {
      select(selectedPassage(editor,version()));
    };
    update();
    editor.on("selectionUpdate",update);
    editor.on("update",update);
    return ()=>{editor.off("selectionUpdate",update);editor.off("update",update);};
  },[instance,library,!!thread]);
  // Keep the start of a long answer readable. Streaming must never drag
  // someone back to the bottom while they are reading earlier messages.
  const follow=useRef(true);
  useLayoutEffect(()=>{
    const scroll=end.current;
    if(!scroll || !follow.current) return;
    const last=scroll.lastElementChild as HTMLElement|null;
    if(!last) return;
    const top=last.getBoundingClientRect().top-scroll.getBoundingClientRect().top+scroll.scrollTop;
    scroll.scrollTop=Math.min(top,scroll.scrollHeight-scroll.clientHeight);
  },[thread?.turns.length,thread?.id,pending,error,progress,options,mobileChat,review?.turn]);
  const initial = useRef(true);
  const lastAsk = useRef(0);
  useEffect(()=>{
    if(!thread || pending || review) return;
    if(!initial.current && lastAsk.current===ask) return;
    const editor=instance.current;
    if(!editor) return;
    const snapshot=selectedPassage(editor,version());
    const explicit=lastAsk.current!==ask;
    lastAsk.current=ask;
    initial.current=false;
    if(snapshot.text && (explicit || (!thread.draft && !thread.context))) {
      persist({...thread,context:{label:"Selected text",passage:true,...snapshot}});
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
      main.forEach(node => node.inert = mobile.matches && (!review || mobileChat));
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
  },[library,review,mobileChat]);
  useEffect(()=>{
    const esc = (e:KeyboardEvent) => {
      if (e.key==="Escape" && !e.defaultPrevented && !e.isComposing &&
          !(e.target as Element).closest?.('[role="menu"],dialog') &&
          (matchMedia("(max-width:900px)").matches || (e.target as Element).closest?.(".desk-chat"))) {
        e.preventDefault(); if(options) openOptions(undefined); else if(mobileChat && review) backToReview(); else close();
      }
    };
    window.addEventListener("keydown",esc);
    return ()=>window.removeEventListener("keydown",esc);
  },[close,options,mobileChat,review]);

  function persist(next:Thread) {
    setOffer(false);
    const base=revision.current;
    revision.current=crypto.randomUUID();
    const updated={...next,revision:revision.current};
    setThread(updated);
    saveChat(key,base,updated).then(separate=>{warn(false);setConflict(separate);},()=>warn(true));
  }
  async function conversations() {
    if(options) {openOptions(undefined);return;}
    if(!thread || active.current || review) return;
    const expected=revision.current;
    try {
      const saved=await load<Thread>(key);
      if(expected!==revision.current || active.current) return;
      if(saved) {
        revision.current=saved.revision;
        setThread(restoreThread(saved));
        setConflict(false);
      }
      openOptions("chats");
    } catch { fail("Couldn’t open saved conversations."); }
  }
  function draft(text:string,context=attachment) {
    if (!thread) return;
    persist({...thread,draft:text,context});
    fail("");
  }
  // Lock the scope at attachment time. A collapsed selection must never
  // silently expand a passage request to include the whole document.
  const context = ():Attachment => {
    const editor=instance.current!;
    const chosen=selectedPassage(editor,version());
    if(chosen.text) return {label:"Selected text",passage:true,...chosen};
    return {label:title,passage:false,...documentText,source:{scope:crypto.randomUUID(),version:version(),from:0,to:editor.state.doc.content.size}};
  };
  const stale=!!attachment && attachment.source?.version!==version();
  // Recheck after undo or reload without hashing on every keystroke.
  const hasSaved=thread?.turns.some(t=>t.proposal?.fingerprint && t.proposal.source.version!==version());
  useEffect(()=>{
    const editor=instance.current;
    if(!hasSaved || !editor || review) return;
    const snapshot=editor.state.doc;
    const timer=setTimeout(async()=>{
      const hash=await fingerprint(snapshot);
      if(instance.current===editor && editor.state.doc===snapshot) setVerified({doc:snapshot,hash});
    },300);
    return ()=>clearTimeout(timer);
  },[hasSaved,doc,review,instance]);
  // Refresh the saved proposal once typing pauses. A click before this
  // debounce finishes goes through the same checks in reopen().
  useEffect(()=>{
    const last=deferred.current;
    if(!thread || !last || !verified || verified.doc!==instance.current?.state.doc ||
       last.doc===verified.doc || review || pending || active.current) return;
    const index=thread.turns.findIndex(t=>t.proposal===last.proposal && !t.outcome);
    if(index<0) return;
    const proposal=rebaseProposal(last,verified.doc,version());
    if(proposal) proposal.fingerprint=verified.hash;
    deferred.current=proposal?{doc:verified.doc,proposal}:undefined;
    record(index,proposal?{proposal}:{outcome:"Draft changed"},attachment);
  },[verified,review,pending]);
  // Restore the original, still-authorized scope after undo. A matching
  // hash includes marks and rich nodes. Never refresh an unrelated selection.
  useEffect(()=>{
    const editor=instance.current;
    if(!thread || !editor || !verified || verified.doc!==editor.state.doc || review || pending) return;
    const scope=scopeKey(attachment,thread.reference);
    const last=lastAcceptance.current;
    if(last?.chat===thread.id && last.doc.eq(editor.state.doc) && thread.turns[last.index]?.outcome==="Undone") {
      const turns=thread.turns.map((t,i)=>i!==last.index?t:{...t,decisions:last.decisions,
        outcome:last.partial?"Partially accepted" as const:"Accepted" as const});
      // Redo may update a still-attached passage but never grant fresh access.
      const context=last.scope===scope && last.target?.source && attachment?.source?.scope===last.target.source.scope ?
        {...last.target,source:{...last.target.source,version:version()}}:attachment;
      persist({...thread,turns:refreshNotes(turns,context,pinned?.source?.version),context});
      return;
    }
    if(!changed) return;
    const turn=thread.turns.slice().reverse().find(item=>historyScope(item)===scope &&
      (item.outcome==="Accepted" || item.outcome==="Partially accepted") &&
      item.proposal?.fingerprint===verified.hash);
    const proposal=turn?.proposal;
    if(!turn || !proposal) {
      // An accepted draft was pinned automatically. Stop sharing it once
      // its text is out of date instead of requiring a new selection.
      if(attachment?.generated || attachment?.label==="Inserted text")
        persist({...thread,context:undefined});
      return;
    }
    const source={...(proposal.parent?.source??proposal.source),version:version()};
    const context=proposal.draft && !proposal.ops?undefined:proposalContext(editor,{...proposal,...proposal.parent,source});
    // Undo removes the generated passage. Its reply still belongs to its
    // original source, never to whatever happens to be attached now.
    const turns=thread.turns.map(t=>t!==turn?t:{...t,insertedScope:undefined,
      outcome:"Undone" as const,decisions:[],pending:undefined,residual:undefined});
    persist({...thread,context,turns:refreshNotes(turns,context,pinned?.source?.version)});
  },[verified,thread,changed,review,pending]);
  function replayable(turn:Turn) {
    if(turn.pending?.source.version===version()) return turn.pending;
    if(turn.residual?.source.version===version()) return turn.residual;
    const original=turn.proposal;
    if(original && ((!turn.outcome && deferred.current?.proposal===original) || original.source.version===version() ||
      (verified && verified.doc===instance.current?.state.doc && original.fingerprint===verified.hash)))
      return original;
  }
  // Reanchor comments only across our own decisions and matching undo
  // snapshots. Ordinary typing still invalidates stale comments.
  function refreshNotes(turns:Turn[],context?:Attachment,previousVersion?:string) {
    const source=context?.source;
    if(!source || !previousVersion || previousVersion===source.version || !turns.some(t=>t.notes?.length)) return turns;
    const scope=scopeKey(context,thread?.reference);
    const spans=spansFor(instance.current!.state.doc,source);
    return turns.map(item=>{
      if(!item.notes?.length || item.scope!==scope || item.source?.version!==previousVersion) return item;
      const notes=item.notes.map(note=>{
        const matches=spans.flatMap(({text},id)=>text.includes(note.quote)?[id]:[]);
        const id=matches.length===1?matches[0]:-1;
        const text=spans[id]?.text;
        return {...note,id:text && text.indexOf(note.quote)===text.lastIndexOf(note.quote)?id:-1};
      });
      return {...item,source,notes};
    });
  }
  function record(index:number,patch:Partial<Turn>,context=thread?.context) {
    if(!thread) return;
    const turns=thread.turns.map((item,i)=>i===index?{...item,...patch}:item);
    persist({...thread,context,turns:refreshNotes(turns,context,review?.proposal.source.version)});
  }
  useLayoutEffect(()=>{
    if(review && instance.current?.state.doc!==review.doc) {
      active.current?.abort();
      record(review.turn,{outcome:"Draft changed"});
      showReview(undefined);
      if(matchMedia("(max-width:900px)").matches) close();
    }
  },[doc,review]);
  // Reconstruct only the authorized source after accepting edits. Never
  // infer document access from a collapsed selection or an old chat turn.
  function proposalContext(editor:Editor,proposal:Proposal):Attachment|undefined {
    const {source,passage}=proposal;
    if(!source.scope || source.version!==version()) return;
    if(proposal.insert || (source.from===source.to && proposal.ops)) return thread?.context?.source?.scope===source.scope?thread.context:undefined;
    if(passage) {
      // An edit of an auto-pinned draft is still part of that draft. It
      // should keep its name and detach when the writer edits it manually.
      const generated=attachment?.source?.scope===source.scope && !!attachment.generated;
      return {...selectedPassage(editor,source.version,source),source,passage,generated,
        label:generated?attachment.label:"Selected text"};
    }
    return {...passageFor(math=>plainText(editor.getJSON(),math)),source,label:title,passage:false};
  }
  function finish(accept:boolean,index?:number) {
    const editor=instance.current;
    if(!review || !editor || editor.isDestroyed || !thread || active.current) return;
    if(editor.state.doc!==review.doc || version()!==review.proposal.source.version) {
      record(review.turn,{outcome:"Draft changed"});
      showReview(undefined);
      return;
    }
    const turn=thread.turns[review.turn];
    const acted=index===undefined?review.edits:[review.edits[index]];
    const decisions=[...(turn.decisions??[]),...acted.slice(0,12).map(e=>
      (accept?"Accepted":"Rejected")+" “"+e.text.slice(0,200)+"” → “"+e.replacement.slice(0,200)+"”")].slice(-12);
    const next=decide(editor,review,accept,index,version);
    // Resume uses only pending decisions. Review again can independently
    // reconsider rejected cells after the other edits have been accepted.
    let residual=next.proposal;
    const original=turn.proposal?.ops?.[0];
    if(acted[0].cell && original?.op==="table" && review.plan) {
      const table=next.doc.nodeAt(review.plan.range.from)!;
      const {top=0,left=0}=next.proposal.source.cells??{};
      const steps=original.steps.filter(s=>s.action==="set" &&
        table.child(top+s.row-1).child(left+s.column-1).textContent!==s.text);
      const ops=[{...original,steps}];
      if(steps.length) residual={...next.proposal,ops,draft:operationText(ops)};
    }
    const partial=accept ? !!next.proposal.changes.length || residual!==next.proposal : review.applied;
    let nextContext=attachment;
    const attached=attachment?.source;
    if(accept && attached?.scope && attached.scope===review.proposal.source.scope && !attachment?.cursor &&
       (!attachment?.passage || review.proposal.parent || attached.cells || review.proposal.ops?.every(op=>op.op==="table") ||
       (attachment.generated && review.patches?.every(p=>p.range.from>=attached.from && p.range.to<=attached.to)))) {
      const delta=next.doc.content.size-review.doc.content.size;
      const to=attachment?.passage?attached.to+delta:next.doc.content.size;
      nextContext=proposalContext(editor,{...next.proposal,passage:attachment?.passage,
        source:{...attached,version:version(),to}});
    } else if(accept && review.proposal.draft) {
      // Continue with just the generated text. Never attach the surrounding
      // manuscript as a side effect of inserting a draft or an answer.
      const insert=review.proposal.insert;
      const from=insert?review.proposal.source.to:isBlank(review.doc)?1:review.doc.content.size+1;
      const to=insert?from+editor.state.doc.content.size-review.doc.content.size:editor.state.doc.content.size-1;
      let range=review.plan?.inserted??{from,to};
      if(review.patches && review.plan) {
        const delta=review.patches.slice(0,review.patches.indexOf(review.plan as typeof review.patches[number]))
          .reduce((n,p)=>n+p.blocks.size-(p.range.to-p.range.from),0);
        range={from:range.from+delta,to:range.to+delta};
      }
      const passage=selectedPassage(editor,version(),range);
      nextContext=passage.source?{...passage,label:insert?"New passage":"Draft",passage:true,generated:true}:undefined;
    } else if(accept && attachment?.source?.scope===review.proposal.source.scope) {
      nextContext=proposalContext(editor,next.proposal);
    }
    if(accept) lastAcceptance.current={chat:thread.id,index:review.turn,doc:next.doc,target:nextContext,
      decisions,scope:scopeKey(nextContext,thread.reference),partial};
    follow.current=true;
    record(review.turn,{
      pending:next.edits.length ? pendingProposal(next) : undefined,
      insertedScope:accept && review.proposal.draft && nextContext?.source ? scopeKey(nextContext,thread.reference) : undefined,
      outcome:partial?"Partially accepted":accept?"Accepted":next.edits.length?undefined:"Discarded",
      residual:partial?residual:undefined,decisions,
    },nextContext);
    if(next.edits.length) {
      showReview({...next,turn:review.turn,applied:partial,authorizedScope:review.authorizedScope,
        decision:index!==undefined?{previous:review,turn,index,accepted:accept,target:attachment}:undefined});
      return;
    }
    showReview(undefined);
    openMobile(false);
    if(accept) notify("Changes accepted");
    if(matchMedia("(max-width:900px)").matches) close();
    requestAnimationFrame(()=>{
      if(editor.isDestroyed) return;
      if(!editor.state.selection.empty) editor.commands.setTextSelection(editor.state.selection.to);
      editor.view.focus();
    });
  }
  // Rejections only affect the preview. Each individual acceptance also
  // owns a closed editor history event. Never undo unrelated typing.
  function undoDecision() {
    const decision=review?.decision;
    const editor=instance.current;
    if(!editor || !review || !decision || active.current || editor.state.doc!==review.doc) return 0;
    const {previous,turn,index,accepted,target}=decision;
    if(accepted && !editor.commands.undo()) return index;
    if(!editor.state.doc.eq(previous.doc)) return index;
    const source={...previous.proposal.source,version:version()};
    const context=target?.source ? {...target,source:{...target.source,version:version()}}:target;
    record(previous.turn,{outcome:turn.outcome,decisions:turn.decisions,pending:turn.pending,residual:turn.residual},context);
    showReview({...previous,doc:editor.state.doc,proposal:{...previous.proposal,source}});
    return index;
  }
  // Focus only once the portal is mounted and the editor is no longer inert.
  // When the last individual decision disappears, return to the mode control.
  useLayoutEffect(()=>{
    if(!review || mobileChat) return;
    const bar=reviewSlot.current?.querySelector<HTMLElement>(".review-bar");
    (bar?.querySelector<HTMLElement>(".review-compare") ?? bar)?.focus({preventScroll:true});
  },[review?.turn,review?.edits.length===1,mobileChat,reviewSlot]);
  function startReview(next:Review,turn:number,applied=false) {
    const editor=instance.current!;
    if(!editor.state.selection.empty) editor.commands.setTextSelection(editor.state.selection.to);
    openMobile(false);
    showReview({...next,turn,applied});
  }
  async function reopen(turn:Turn,index:number) {
    const editor=instance.current;
    const proposal=replayable(turn);
    if(!editor || !proposal || active.current) return;
    const snapshot=editor.state.doc;
    const controller=new AbortController();
    active.current=controller;
    try {
      fail("");
      const waiting=deferred.current;
      let candidate=proposal;
      if(waiting?.proposal===proposal && waiting.doc!==snapshot) {
        const updated=rebaseProposal(waiting,snapshot,version());
        if(!updated) {
          deferred.current=undefined;
          return record(index,{outcome:"Draft changed"});
        }
        updated.fingerprint=await fingerprint(snapshot);
        candidate=updated;
      }
      const checked=await prepareProposal(snapshot,{...candidate,source:{...candidate.source,version:version()}});
      if(controller.signal.aborted || editor.isDestroyed) return;
      if(editor.state.doc!==snapshot || version()!==checked.proposal.source.version) throw new Error();
      if(waiting?.proposal===proposal) deferred.current=undefined;
      if(candidate!==proposal) record(index,{proposal:candidate},attachment);
      startReview(checked,index,!!turn.residual && proposal!==turn.proposal);
    } catch { fail("Couldn’t reopen this suggestion. Select the passage again."); }
    finally { if(active.current===controller) active.current=null; }
  }
  function chooseOption(turn:Turn,index:number,choice:number) {
    const editor=instance.current;
    const source=turn.source;
    const text=turn.options?.[choice];
    if(!editor || !source || !text || !thread || active.current ||
       source.version!==version() || turn.scope!==scopeKey(attachment,thread.reference)) return;
    const spans=spansFor(editor.state.doc,source);
    const runs=turn.optionRuns?.[choice]??[text];
    if(spans.length!==runs.length || spans.every((span,id)=>span.text===runs[id]))
      return fail("This option no longer changes the passage.");
    const proposal:Proposal={source,passage:true,fingerprint:turn.proposal?.fingerprint??turn.optionFingerprint,
      changes:spans.map((span,id)=>({id,before:span.text,text:runs[id]}))};
    const next=prepareReview(editor.state.doc,proposal);
    record(index,{proposal,selectedOption:choice,outcome:undefined,decisions:[],reply:text});
    startReview(next,index);
  }
  function backToReview() {
    openMobile(false);
  }
  function focusMessage() {
    openMobile(true);
    requestAnimationFrame(()=>input.current?.focus({preventScroll:true}));
  }
  function continueHere() {
    const editor=instance.current;
    if(!editor || !thread) return;
    const target=cursorContext(editor,version());
    if(!target) return fail("Place your cursor in a paragraph outside inline code.");
    persist({...thread,context:target,starter:undefined});
    fail("");
    focusMessage();
  }
  async function addAnswer(turn:Turn,index:number) {
    const editor=instance.current;
    if(!editor || !thread || review || active.current || stale || turn.scope!==currentScope) return;
    const doc=editor.state.doc;
    const source=attachment?.source??{from:0,to:doc.content.size,version:version()};
    const proposal:Proposal={source,passage:attachment?.passage,changes:[],draft:turn.reply,
      ops:[{op:"insert",after:attachment?.cursor?"cursor":"end",blocks:[{type:"markdown",text:turn.reply}]}]};
    const controller=new AbortController();
    active.current=controller;
    try {
      proposal.fingerprint=await fingerprint(doc);
      const next=await prepareProposal(doc,proposal);
      if(controller.signal.aborted || editor.isDestroyed) return;
      if(doc!==editor.state.doc || source.version!==version()) return fail("The draft changed. Try adding the answer again.");
      record(index,{proposal,kind:"proposal",explanation:next.patches?.[0].summary});
      startReview(next,index);
    } catch {fail("I couldn’t prepare this answer. The document hasn’t changed.");}
    finally { if(active.current===controller) active.current=null; }
  }
  async function fixNote(turn:Turn,note:Note) {
    const editor=instance.current;
    if(!editor || !thread || !turn.source || !note.replacement || active.current || review ||
       turn.scope!==currentScope || turn.source.version!==version()) return;
    const range=noteRange(editor,turn.source,note);
    if(!range) return fail("That passage changed. Select it again.");
    const doc=editor.state.doc;
    const source={...turn.source,...range};
    const controller=new AbortController();
    active.current=controller;
    try {
      const proposal:Proposal={source,passage:true,parent:{source:turn.source,passage:attachment?.passage},
        fingerprint:await fingerprint(doc),changes:[{id:0,before:note.quote,text:note.replacement}]};
      if(controller.signal.aborted || editor.isDestroyed) return;
      if(doc!==editor.state.doc || source.version!==version()) return fail("That passage changed. Select it again.");
      const next=prepareReview(doc,proposal);
      const fix:Turn={kind:"edit",scope:currentScope,originScope:currentScope,proposal,
        prompt:"Fix “"+note.quote+"”",reply:note.replacement,explanation:note.comment};
      follow.current=true;
      persist({...thread,turns:[...thread.turns,fix]});
      startReview(next,thread.turns.length);
    } catch {fail("That suggestion no longer matches the passage.");}
    finally {if(active.current===controller) active.current=null;}
  }
  function goToNote(turn:Turn,i:number) {
    const editor=instance.current;
    if(!editor || !turn.source || !turn.notes || turn.source.version!==version()) return;
    const range=noteRange(editor,turn.source,turn.notes[i]);
    if(!range) return;
    if(matchMedia("(max-width:900px)").matches) close();
    requestAnimationFrame(()=>{
      if(!editor.isDestroyed && turn.source?.version===version())
        editor.chain().focus().setTextSelection(range).scrollIntoView().run();
    });
  }
  // Replaying saved changes is a local operation. Only an active matching
  // attachment authorizes sending the source or the candidate again.
  const original=review && thread?.turns[review.turn];
  const origin=original?.originScope??original?.scope;
  const detached=review && review.authorizedScope!==scopeKey(attachment,thread?.reference) && (
    (review.proposal.source.scope && attachment?.source?.scope!==review.proposal.source.scope) ||
    (origin && origin!==scopeKey(attachment,thread?.reference))
  );
  function reattach() {
    const editor=instance.current;
    if(!editor || !thread || !review || editor.state.doc!==review.doc) return;
    const proposal=review.proposal;
    if(!proposal.source.scope) {
      // A generated draft or copied answer may quote a removed reference.
      // Reauthorize just the visible candidate. Never reattach that reference.
      persist({...thread,context:undefined});
      showReview({...review,authorizedScope:scopeKey(undefined,thread.reference)});
      focusMessage();
      return;
    }
    const target=proposal.insert?undefined:proposalContext(editor,proposal.parent?
      {...proposal,...proposal.parent,source:{...proposal.parent.source,version:version()}}:proposal);
    if(!target) return fail("Choose the cursor again to continue.");
    // Explicitly reauthorise this source, without restoring a detached reference.
    persist({...thread,context:target});
    showReview({...review,authorizedScope:scopeKey(target,thread.reference)});
    fail("");
    focusMessage();
  }
  function submit() {
    const text=thread?.draft.trim();
    if(capturing) return;
    if(text && !visual && !attachment && !review && !starter &&
        documentText.text.trim() && !thread?.skipDocument) {
      setOffer(true);
      fail("");
      return;
    }
    void send();
  }
  const send = async (shortcut?:string,regenerate=false,chosen?:Attachment,label?:string) => {
    setOffer(false);
    const typed=thread?.draft.trim();
    const prompt=shortcut ?? (typed && (starter?.[2]??"")+typed);
    const editor=instance.current;
    if (capturing || !thread || !prompt || active.current || !editor || editor.isDestroyed) return;
    // Consent is a local choice, independent of a successful model call.
    if(offer) persist({...thread,context:chosen,skipDocument:!chosen});
    if(detached) return fail("Reattach the original text to refine this suggestion.");
    if(stale && !review) return fail(attachment?.cursor ?
      "The draft changed. Choose your cursor again before continuing." :
      "The draft changed. Reattach the text or remove it before sending.");
    const snapshot=editor.state.doc;
    const target=review?proposalContext(editor,review.proposal):chosen??attachment;
    const source=review?.proposal.source ?? target?.source ?? {version:version(),from:0,to:snapshot.content.size};
    const blank=isBlank(snapshot);
    const cursor=target?.cursor ?? (review?.proposal.insert?{before:"",after:""}:undefined);
    if(target && target.source?.version!==version()) return fail("Choose the text again.");
    if(review && (review.doc!==snapshot || source.version!==version())) return;
    const runs=(!target && !blank) || cursor || (review?.proposal.draft && !review.proposal.ops) ? [] : spansFor(snapshot,source);
    const editable=runs.map(span=>span.text);
    let entries:ReturnType<typeof documentMap>;
    try { entries=target && !cursor && !blank?documentMap(snapshot,source,runs):[]; }
    catch(e) {return fail(e instanceof BlockError?e.message:"Select a smaller table.");}
    const targets=entries.map(entry=>entry.data);
    const scope=scopeKey(target,thread.reference);
    const history=review?.proposal.parent?[]:recent(thread.turns,scope);
    const readOnly=/\b(feedback only|review only|(?:do not|don['’]t) (?:edit|rewrite|change)(?=\s*(?:[.!?,;]|$|(?:it|this|anything|the text|my draft)\b))|no edits)\b/i.test(prompt) ||
      prompt==="What assumptions have I left unexplained here?" || prompt==="Outline my main points in order. Where would a reader lose the thread?";
    const selectionTarget=!!target?.passage && !target.generated && !review?.proposal.draft;
    const request={targets,blank:blank||undefined,userPrompt:prompt,sessionId:thread.id,editable,selection:selectionTarget,
      cursor,history,preferences:thread.preferences||undefined,reference:thread.reference?.text,
      referenceTitle:thread.reference?.label.slice(0,300),readOnly,
      regenerate,refining:review?refining(review):undefined};
    if(prompt.length>limits.maxPromptChars) return fail("Shorten the message to "+limits.maxPromptChars.toLocaleString()+" characters.");
    const bytes=(body:string)=>new TextEncoder().encode(body).length+20*editable.length;
    let body=JSON.stringify(request);
    while(history.length && bytes(body)>limits.maxRequestBytes) {
      history.shift();
      body=JSON.stringify(request);
    }
    if(editable.length>limits.maxSpans || bytes(body)>limits.maxRequestBytes)
      return fail("This request exceeds the writing limit. Select a shorter passage or remove the reference. Nothing was sent.");
    const controller = new AbortController();
    active.current=controller;
    const turn:Turn = {prompt,displayPrompt:label ?? (!shortcut && starter ? typed : undefined),reply:"",scope,originScope:scope};
    const retry=shortcut?"Try again.":"Your prompt is saved. Try again.";
    report("");
    follow.current=true;
    wait(turn);
    fail("");
    try {
      const {visuals,notice}=await sharedVisuals(entries,visual,controller.signal);
      if(controller.signal.aborted || editor.isDestroyed) return;
      if(notice) wait({...turn,visualNotice:notice});
      if(visuals.length) {
        if(snapshot!==editor.state.doc) return fail("Your document changed. Check the attachment and send again.");
        body=JSON.stringify({...request,visuals});
      }
      const response = await fetch((process.env.NEXT_PUBLIC_API_URL || "")+"/api/chat",{
        method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json",Accept:"application/x-ndjson"},
        body,
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        fail(response.status===400 || response.status===413 ? "Try a shorter prompt or attach a smaller passage." :
          response.status===429 || response.status===502 ? "Couldn’t complete that request. "+retry :
          shortcut?"AI is offline. Try again later.":"AI is offline. Your prompt is saved here.");
        return;
      }
      const result = await readReply(response,value=>{if(!controller.signal.aborted)report(value);});
      if (controller.signal.aborted) return;
      const completed:Turn={...turn,visualNotice:notice,kind:result.kind};
      let next:Review|undefined;
      const context=chosen??attachment;
      if(result.kind==="proposal" || result.kind==="edit" || result.kind==="proofread" || result.kind==="draft" || result.kind==="insert") {
        if(readOnly) return fail("The assistant suggested changes when you asked for feedback. Try again for a review.");
        report("Preparing changes…");
        const hash=await fingerprint(snapshot);
        if(controller.signal.aborted) return;
        if(result.kind==="proposal") {
          const ops=operations.parse(result.ops);
          completed.draftLimits=draftLimits(prompt,review?thread.turns[review.turn].draftLimits:undefined);
          completed.proposal={source,ops,changes:[],passage:target?.passage,fingerprint:hash,draft:operationText(ops)};
          if(ops.some(o=>"blocks" in o && o.blocks.some(b=>b.type==="diagram"))) report("Drawing diagram…");
        } else if(result.kind==="draft" || result.kind==="insert") {
          if((result.kind==="insert")!==!!cursor || selectionTarget) throw new Error();
          if(typeof result.text!=="string" || !result.text.trim()) throw new Error();
          completed.draftLimits=draftLimits(prompt,review?thread.turns[review.turn].draftLimits:undefined);
          completed.proposal={source,changes:[],insert:!!cursor || review?.proposal.insert,passage:target?.passage,draft:result.text,fingerprint:hash};

        } else {
          if(!editable.length) throw new Error();
          const changes:Proposal["changes"]=result.changes.map(({id,text}:{id:number;text:string})=>({id,text,before:editable[id]}));
          // A plain run replacement can contain inline TeX. Reuse the
          // structural preview so Accept never writes literal delimiters.
          if(changes.some(c=>hasInlineMath(c.text))) {
            const ops=operations.parse(changes.map(c=>({op:"edit",text:c.text,quote:c.before,
              id:"b"+(1+targets.findIndex(block=>block.content.includes(c.id)))})));
            completed.proposal={source,passage:target?.passage,changes:[],ops,draft:operationText(ops),fingerprint:hash};
          } else completed.proposal={source,passage:target?.passage,changes,proofread:result.kind==="proofread",fingerprint:hash};

        }
        // A comment narrows the operation, not the writer's authorization.
        // Keep the original attachment boundaries for undo and explicit replay.
        completed.proposal.parent=review?.proposal.parent;
        const checked=await prepareProposal(snapshot,completed.proposal);
        if(controller.signal.aborted) return;
        completed.reply=proposedText(checked);
        if(checked.patches) completed.explanation=checked.patches.map(p=>p.summary).filter(Boolean).join(" · ");
        else if(typeof result.explanation==="string") completed.explanation=result.explanation;
        if(editor.isDestroyed) return;
        const current=editor.state.doc;
        const unchanged=current===snapshot && version()===source.version;
        // Opening review makes the editor read-only. Never interrupt someone
        // typing, including the interval after focus but before the first key.
        if(unchanged && !editor.view.hasFocus()) next=checked;
        else if(unchanged || rebaseProposal(checked,current,version()))
          deferred.current={doc:snapshot,proposal:checked.proposal};
        else completed.outcome="Draft changed";
      } else {
        if(result.kind!=="answer" && result.kind!=="review") throw new Error();
        const reply=result.text;
        if(typeof reply!=="string" || !reply.trim()) throw new Error();
        completed.reply=reply;
        if(result.kind==="answer" && Array.isArray(result.options) && result.options.length) {
          const rows:string[][]=result.options.map((value:string|string[])=>Array.isArray(value)?value:[value]);
          const usable=rows.filter(row=>row.length===editable.length && row.some((s,id)=>s!==editable[id]) &&
            row.every(s=>typeof s==="string" && s.trim() && !/[\r\n]/.test(s)));
          let choices=rows.map(row=>row.join(""));
          if(selectionTarget && !readOnly && usable.length && !review) {
            // Render the actual result, including protected text between
            // formatted runs. Never offer to flatten an unmatched choice.
            choices=usable.map(row=>proposedText(prepareReview(snapshot,{source,
              changes:row.map((text,id)=>({id,before:editable[id],text}))})));
            completed.options=choices;
            completed.optionRuns=usable;
            completed.introduction=reply;
            completed.source=source;
            completed.optionFingerprint=await fingerprint(snapshot);
            if(controller.signal.aborted) return;
          }
          completed.reply=[reply,...choices.map((s,i)=>(i+1)+". "+s)].join("\n\n");
        }
        if(result.kind==="review" && Array.isArray(result.notes) && source.version===version() && snapshot===editor.state.doc) {
          completed.notes=result.notes.filter((note:Note)=>editable[note.id] && noteRange(editor,source,note));
          completed.source=source;
        }
      }
      persist({...thread,context,skipDocument:offer?!chosen:thread.skipDocument,starter:undefined,turns:[...thread.turns,completed],draft:shortcut?thread.draft:""});
      if(next) startReview(next,thread.turns.length);
    } catch (error) {
      if (!controller.signal.aborted) fail(error instanceof BlockError?error.message:"Couldn’t get a response. "+retry);
    } finally { active.current=null; wait(undefined); report(""); }
  };
  // Once attached, the excerpt and suggestions follow the saved snapshot,
  // even if the writer moves the caret to a different paragraph.
  const passage = attachment ? (attachment.passage ?? attachment.label==="Selected text") : !!selection;
  const replacement = attachment && selection && (stale || selected.source?.from!==attachment.source?.from ||
    selected.source?.to!==attachment.source?.to || JSON.stringify(selected.source?.cells)!==JSON.stringify(attachment.source?.cells));
  const scope=attachment ?? (selection ? selected : documentText);
  const node=scope.source && root && scope.source.version===version() ? root.nodeAt(scope.source.from) : null;
  const blockLabel=node && scope.source && scope.source.to===scope.source.from+node.nodeSize ?
    node.type.name==="table"?(scope.source.cells?cellLabel(scope.source.cells):"Table"):node.type.name==="drawing"?(node.attrs.scene?.mermaid?"Diagram":"Drawing"):node.type.name==="image"?"Image":node.type.name==="mathBlock"?"Equation":undefined:undefined;
  const words = scope.words ?? scope.text.trim().match(/\S+/g)?.length ?? 0;
  const {pictures,pictureName}=useMemo(()=>{
    let pictures=0,kind:string|undefined;
    if(root && !attachment?.cursor && !stale) root.nodesBetween(scope.source?.from??0,scope.source?.to??root.content.size,node=>{
      if(node.type.name==="drawing" || node.type.name==="image") { pictures++; kind=node.type.name; }
      return false;
    });
    return {pictures,pictureName:pictures===1 && scope.words===0?kind:undefined};
  },[root,scope,stale,attachment]);
  const pictureLabel=pictures===1?"1 image":pictures+" images";
  const currentScope=scopeKey(attachment,thread?.reference);
  const shared=attachment && thread?.turns.some(turn=>historyScope(turn)===currentScope);
  const limitsForReview=review && thread?.turns[review.turn].draftLimits;
  const draftText=review?.proposal.draft;
  const draftWords=useMemo(()=>{
    const schema=instance.current?.schema;
    if(!draftText || !schema) return 0;
    return countWords(review?.blocks?schema.topNodeType.create(null,review.blocks):
      schema.nodes.paragraph.create(null,schema.text(draftText)));
  },[draftText,review?.blocks,instance]);
  const notice=useMemo(()=>{
    if(!limitsForReview || !draftText) return "";
    const notes=[];
    const {maxWords,verifyFacts}=limitsForReview;
    if(maxWords!==undefined) {
      const count=draftWords;
      if(count>maxWords) notes.push(count.toLocaleString()+" words · "+(count-maxWords).toLocaleString()+" over your limit.");
    }
    if(verifyFacts) notes.push("Check factual details against your source before accepting.");
    return notes.join(" ");
  },[limitsForReview,draftText,draftWords]);
  const ideas=blockLabel==="Table" ? tableIdeas : passage ? passageIdeas : words ? draftIdeas : startIdeas;
  return <>
    {review && instance.current && reviewSlot.current && createPortal(
      <><ReviewBar key={review.turn} editor={instance.current} review={review} finish={finish}
        busy={!!pending} refine={focusMessage} undoDecision={review.decision?undoDecision:undefined}/>
      {notice && <p className="review-notice" role="status">{notice}</p>}</>,reviewSlot.current)}
    <button className="chat-scrim" aria-label="Dismiss assistant" onClick={close} tabIndex={-1}/>
    <aside ref={panel} className={"desk-chat"+(review && mobileChat?" refining":"")} aria-label="AI assistant">
      <header><Ink size={25}/>Ink <span>AI assistant</span>
        {!review && <button className="bare-icon chat-history" title="Conversations and preferences" aria-label="Conversations and preferences" disabled={!thread || !!pending}
          onClick={()=>void conversations()}><History size={17}/></button>}
        {review && <button className="review-link mobile-back" onClick={backToReview}>Back to review</button>}
        <button className="bare-icon" title="Close assistant" onClick={close}><X size={17}/></button>
      </header>
      {options && thread ? <ChatOptions thread={thread} fileId={fileId} initial={options}
        back={()=>openOptions(undefined)} save={next=>{persist(next);openOptions(undefined);fail("");}}/> : <>
      <div className="chat-thread" ref={end} onScroll={e=>{
        const el=e.currentTarget;
        follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<30;
      }}>
        {thread && !thread.turns.length && !pending && !offer && !stale && !visual && pictureName &&
          <div className="chat-welcome"><button onClick={()=>void send("Describe this "+pictureName+" in one or two short sentences.",false,attachment??context(),"Describe this "+pictureName)}>
            <Eye size={16}/>Describe this {pictureName}<ArrowUpRight size={14}/>
          </button></div>}
        {thread && !thread.turns.length && !pending && !offer && !attachment?.cursor && !stale && !visual && !pictureName && (!blockLabel || blockLabel==="Table") && <div className="chat-welcome">
          {!attachment && !selection && reading && <button className="local-check" onClick={()=>{
            const editor=instance.current;
            if(!editor) return;
            editor.chain().focus().setTextSelection({from:reading.from,to:reading.to}).scrollIntoView().run();
            if(innerWidth<=900) close();
          }}>
            <strong>{reading.message}<ArrowUpRight size={14}/></strong>
            <span>{reading.excerpt}</span>
          </button>}
          {!words && <small>Get started</small>}
          {ideas.map(([Icon,label,prompt],index)=>
            <button key={label} aria-pressed={words?undefined:thread.starter===index}
              title={words?(passage?"Use this passage":"Use this document"):undefined}
              onClick={()=>{
                if(words) {
                  void send(prompt,false,attachment??context(),label);
                  return;
                }
                persist({...thread,starter:index});
                fail("");
                input.current?.focus();
              }}><Icon size={16}/>{label}{starter?.[1]===label?<Check size={14}/>:<ArrowUpRight size={14}/>}</button>)}
        </div>}
        {thread && [...thread.turns,...(pending?[pending]:[])].map((turn,i)=>
          <div className="chat-turn" key={i}>
            {!(turn.proposal?.insert && !turn.scope && turn.prompt==="Insert at cursor") &&
              <div className="question">{turn.displayPrompt??turn.prompt}</div>}
            {turn.visualNotice && <small className="visual-notice">{turn.visualNotice}</small>}
            <div className="reply" aria-live="polite">
            <Ink size={18}/>
            {turn.options && <div className="answer-options">{turn.introduction}
              {turn.options.map((text,n)=><div key={n}><span>{n+1}. {text}</span>
                {turn.selectedOption===n && review?.turn!==i && <small><Check size={13}/>Chosen</small>}
                {turn.source?.version===version() && currentScope===turn.scope && !pending &&
                  <button className="review-link" aria-label={"Use option "+(n+1)}
                    onClick={()=>chooseOption(turn,i,n)}>{review?.turn===i && turn.selectedOption===n?"Previewing":"Use this"}</button>}
              </div>)}
            </div>}
            {turn.proposal ? <>
              {turn.options ? null : turn.explanation ? <div className="suggestion-summary">{turn.explanation}</div> :
                <div className="suggestion-glimpse">{turn.proposal.draft ?? turn.proposal.changes[0]?.text}</div>}
              <span className="suggestion-label">{review?.turn===i || !turn.outcome ?
                turn.kind==="proposal"?"Suggested changes":turn.kind==="blocks"?(turn.proposal.structure?.placement==="format"?"Suggested formatting":turn.proposal.structure?.placement==="replace"?"Suggested replacement":turn.proposal.structure?.blocks.length===1 && turn.proposal.structure.blocks[0].type==="diagram"?"Suggested diagram":"Suggested blocks"):turn.kind==="draft"?"Suggested draft":turn.kind==="proofread"?"Proofreading":"Suggested edit" : turn.outcome}
                {review?.turn===i && (turn.kind==="draft" ?
                  " · "+draftWords.toLocaleString()+(draftWords===1?" word":" words") :
                  review.edits.length>1?" · "+review.edits.length+" changes":"")}</span>
              {review?.turn!==i && (replayable(turn) ?
                <button className="review-link" disabled={!!pending} onClick={()=>reopen(turn,i)}>
                  {review?"Preview this version":turn.pending && replayable(turn)===turn.pending?"Resume review":turn.outcome?"Review again":"Review in editor"}
                </button> :
                !review && turn.outcome!=="Accepted" && <span>The draft changed. You can still compare the saved text.</span>)}
              <div hidden={review?.turn===i}><SavedDiff proposal={turn.proposal}/></div>
            </> : turn.options ? null : turn.reply ? <>{turn.kind==="review" && <span className="suggestion-label">Review</span>}<div className="assistant-prose"><Markdown remarkPlugins={[remarkGfm]} skipHtml
                allowedElements={["table","tr","th","td","thead","tbody","p","strong","em","ol","ul","li","blockquote","code","pre","br","h1","h2","h3","h4"]}
                unwrapDisallowed>{turn.reply}</Markdown></div></> :
              <Waiting progress={progress}/>}</div>
            {canAddAnswer(turn) && !attachment?.source?.cells && !pending && !review && !stale && turn.scope===currentScope &&
              <button className="review-link" onClick={()=>void addAnswer(turn,i)}>Add to document</button>}
            {turn.notes?.map((note,n)=><div key={n}><button className="review-note" disabled={note.id<0 || !!review || turn.source?.version!==version()}
              onClick={()=>goToNote(turn,n)}>
              <strong><MapPin size={13}/>“{note.quote}”</strong>{note.comment}
            </button>
            {note.replacement && note.id>=0 && !review && !pending && turn.source?.version===version() && currentScope===turn.scope &&
              <button className="review-link" onClick={()=>void fixNote(turn,note)}>Fix this</button>}
            </div>)}
            <div className="response-actions">
            {turn.reply && <button className="bare-icon" title="Copy response" onClick={async()=>{
              try { await navigator.clipboard.writeText([turn.reply,...(turn.notes??[]).map(n=>"“"+n.quote+"” — "+n.comment)].join("\n\n"));copy(i);setTimeout(()=>copy(-1),1700); }
              catch {fail("Select the response to copy it.");}
            }}>{copied===i?<Check size={14}/>:<Copy size={14}/>}</button>}
            {turn.outcome==="Draft changed" && !review && !pending && !stale && i===thread.turns.length-1 &&
              historyScope(turn)===currentScope && !replayable(turn) &&
              <button className="review-link" onClick={()=>void send(turn.prompt,false,undefined,turn.displayPrompt)}>Try again</button>}
            {!review && !pending && (!turn.outcome || turn.outcome==="Discarded") && i===thread.turns.length-1 && historyScope(turn)===scopeKey(attachment,thread.reference) && !stale &&
              <button className="bare-icon" title="Regenerate response" aria-label="Regenerate response" onClick={()=>void send(turn.prompt,true,undefined,turn.displayPrompt)}><RotateCcw size={14}/></button>}
            </div>
          </div>)}
      </div>
      {conflict && <p role="status">Chat changed in another tab. This copy is saved separately in Conversations.</p>}
      {saveError && <p role="alert">Couldn’t save chat in this browser.</p>}
      {error && <p role="alert">{error}</p>}
      {offer && !review && !attachment && !pending && <div className="context-offer">
        <span role="status">Include {pictureName?"this "+pictureName:selection?"the selected passage":"this document"} in this chat?{pictures>0 && !pictureName?" Includes "+pictureLabel+".":""}</span>
        <div className="quick-refine">
          <button onClick={()=>{const target=context(); if(target.passage===!!selection) void send(undefined,false,target);}}>
            {pictureName?"Send with "+pictureName:selection?"Send with selection":"Send with document"}
          </button>
          <button onClick={()=>void send()}>{pictureName?"Send without it":"Send without text"}</button>
        </div>
      </div>}
      {detached && <div className="quick-refine">
        <span>Local preview only</span>
        {!review.proposal.source.scope ? <button onClick={reattach}>Use saved suggestion</button> :
          !review.proposal.insert && <button onClick={reattach}>{(review.proposal.parent?.passage??review.proposal.passage)?"Reattach passage":"Reattach document"}</button>}
      </div>}
      {review && !detached && !pending && <div className="quick-refine">
        {review.proposal.ops || review.proposal.structure ? null : review.proposal.proofread?<button onClick={()=>void send("Why did you suggest these corrections?")}>Explain corrections</button>:<>
          <button onClick={()=>void send("Make it shorter.")}>Shorter</button>
          <button onClick={()=>void send("Make it sound more natural.")}>More natural</button>
        </>}
        {!review.proposal.parent && <button onClick={()=>void send(original!.prompt,true,undefined,original!.displayPrompt)}><RotateCcw size={12}/>Try again</button>}
      </div>}
      {!detached && <div className="chat-compose">
        {visual && <SnapshotChip image={visual} disabled={!!pending} remove={()=>{setImage(undefined);input.current?.focus();}}/>}
        {visual?.notice && <small className="visual-notice">{visual.notice}</small>}
        {visual?.source==="page" && !attachment && !review && !!scope.text.trim() &&
          <button className="review-link" disabled={!!pending} onClick={()=>thread && draft(thread.draft,context())}>
            Attach {selection?"selection":"document"} for edits
          </button>}
        {capturing && <small role="status">Preparing image…</small>}
        {!review && attachment && <div className="attached-paper">
          <details key={attachment.source?.scope+":"+thread?.turns.length} open={!blockLabel && !shared && (passage || !!attachment.cursor)}>
            <summary>
              {attachment.cursor ? <TextCursorInput size={14}/> : passage ? <Quote size={14}/> : <FileText size={14}/>}
              {blockLabel?<span>{blockLabel}</span>:<><span>{attachment.label}</span> · {pictures?pictureLabel:words.toLocaleString()+(words===1?" word":" words")}</>}
              <ChevronDown size={13}/>
            </summary>
            <blockquote><MathText text={attachment.cursor ? "…"+attachment.cursor.before.slice(-100)+"│"+attachment.cursor.after.slice(0,50) : attachment.preview ?? attachment.text} math={attachment.math}/></blockquote>
          </details>
          <button className="bare-icon" title="Remove context" aria-label="Remove context" disabled={!!pending}
            onClick={()=>{persist({...thread!,context:undefined,skipDocument:thread!.skipDocument || !attachment.passage});
              const editor=instance.current;
              if(editor && !editor.state.selection.empty) editor.commands.setTextSelection(editor.state.selection.to);
              fail(""); input.current?.focus();}}><X size={14}/></button>
          {replacement && <button className="replace-selection" disabled={!!pending} onClick={()=>{ draft(thread!.draft,context()); input.current?.focus(); }}>Use new selection</button>}
          {stale && !replacement && <small>Earlier text · {attachment.cursor?
            <button onClick={continueHere} disabled={!!pending}>Update cursor</button>:passage?"Select the passage again":
            <button onClick={()=>{ if(thread && !selection) draft(thread.draft,context()); }} disabled={!!pending}>Reattach document</button>}</small>}
        </div>}
        {thread?.reference && <button className="context-chip reference" title="Remove reference" disabled={!!pending || !!review}
          onClick={()=>persist({...thread,reference:undefined})}><BookOpen size={13}/><span>{thread.reference.label}</span><X size={12}/></button>}
        <textarea ref={input} rows={2} placeholder={review?"Refine this suggestion…":starterIndex!==undefined?topicHints[starterIndex]:attachment?.cursor?"How should the writing continue?":"Ask Ink a question or request an edit…"} data-gramm="false" aria-label="Message" disabled={!thread}
          onPaste={e=>{
            const file=e.clipboardData.files[0];
            if(!file?.type.startsWith("image/")) return;
            e.preventDefault();
            if(!pending && !capturing && !review) attachImage(upload(file));
            else fail("Finish the current request before attaching an image.");
          }}
          readOnly={!thread || !!pending} value={pending ? "" : thread?.draft||""} onChange={e=>draft(e.target.value)}
          onKeyDown={e=>{if (e.key==="Enter" && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault(); submit();}}}/>
        <div>
          {!review && <>
          {starter && <button className="context-chip" aria-label="Clear starter" title="Clear starter" disabled={!!pending}
            onClick={()=>{persist({...thread!,starter:undefined});input.current?.focus();}}><span>{starter[1]}</span><X size={12}/></button>}
          <AttachMenu editor={()=>instance.current!.view.dom} attach={attachImage} disabled={!thread || !!pending || capturing}
            context={!attachment && scope.text.trim()?()=>{if(thread) draft(thread.draft,context());}:undefined}
            selection={!!selection} reference={()=>openOptions("reference")}/>
          {!selection && !attachment && !!words && <button className="bare-icon" disabled={!thread || !!pending} title="Continue writing at cursor" aria-label="Continue writing at cursor"
            onClick={continueHere}><TextCursorInput size={16}/></button>}
          </>}
          {pending ? <button className="send" title="Stop response" onClick={()=>active.current?.abort()}><Square size={13} fill="currentColor"/></button>
            : <button className="send" title="Send message" disabled={capturing || !thread?.draft.trim()} onClick={submit}><ArrowUp size={18}/></button>}
        </div>
      </div>}
      </>}
    </aside>
  </>;
}
