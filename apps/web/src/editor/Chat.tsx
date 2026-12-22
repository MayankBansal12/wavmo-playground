import limits from "../../../../packages/config/assistant.json";
import Markdown from "react-markdown";
import { createPortal } from "react-dom";
import { proposedText, decide, fingerprint, isBlank, SavedDiff, prepareProposal, prepareReview, ReviewBar, spansFor, type Source, type Proposal, type Review } from "./Review";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Editor, JSONContent } from "@tiptap/react";
import { ArrowUp, ArrowUpRight, Check, Copy, FileText, Sparkles, WandSparkles, ChevronDown, ListTree, Lightbulb, Workflow, PenLine, Paperclip, Quote, Square, X, BookOpen, History, MapPin, RotateCcw, TextCursorInput } from "lucide-react";
import { docKey, load, saveChat } from "./store";
import { countWords } from "./Outline";
import { MathText } from "./MathText";
import { plainText } from "./VersionHistory";

import { blockText, replaceable } from "./structuredReview";
import { BlockError } from "./draftBlocks";
import {ChatOptions} from "./ChatOptions";
import {cursorContext, draftLimits, fresh, historyScope, restoreThread, noteRange, readReply, recent, refining, pendingProposal, scopeKey,
  type Note, type Attachment, type Passage, type Thread, type Turn} from "./conversation";
import "./conversation.css";

const passageIdeas = [
  [PenLine,"Tighten this passage","Make this passage more concise. Preserve the meaning and my voice."],
  [WandSparkles,"Proofread","Proofread this passage for grammar, spelling and punctuation. Keep my voice."],
  [Workflow,"Visualize this passage","Draw a diagram of this passage. Keep the original text and add the diagram below."],
  [Lightbulb,"Check the reasoning","What assumptions have I left unexplained here?"],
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
] as const;

const topicHints = ["What would you like to write about?", "What’s your idea?", "What would you like to outline?"];

// Only real formula nodes are typeset. Literal dollar amounts stay text.
// Keep the exact source separate from the short, human-readable quote.
function passageFor(read:(math?:string[])=>string,words?:number):Passage {
  const math:string[]=[];
  const preview=read(math);
  if(!math.length) return {text:preview,words};
  return {text:read(),preview:preview.slice(0,600),math:math.slice(0,24),words};
}
function selectedPassage(editor:Editor,version:string,{from,to}=editor.state.selection as Pick<Source,"from"|"to">):Passage {
  const {doc}=editor.state;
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
type Props = { version:()=>string; reviewSlot:React.RefObject<HTMLDivElement|null>; ask:number; fileId:string; title:string; instance:React.RefObject<Editor|null>; doc:JSONContent; close:()=>void; library:boolean; focusInput:boolean; notify:(message:string)=>void };

type ActiveReview=Review & {
  turn:number; applied:boolean; authorizedScope?:string;
  decision?:{previous:ActiveReview; turn:Turn; index:number; accepted:boolean; target?:Attachment};
};
export function Chat({version,reviewSlot,ask,fileId,title,instance,doc,close,library,focusInput,notify}:Props) {
  const key = docKey(fileId,"chat");
  const [thread,setThread] = useState<Thread>();
  const [review,showReview] = useState<ActiveReview>();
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
      persist({...thread,turns,context});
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
    const source={...proposal.source,version:version()};
    const context=proposal.draft?undefined:proposalContext(editor,{...proposal,source});
    // Undo removes the generated passage. Its reply still belongs to its
    // original source, never to whatever happens to be attached now.
    const turns=thread.turns.map(t=>t!==turn?t:{...t,insertedScope:undefined,
      outcome:"Undone" as const,decisions:[],pending:undefined,residual:undefined});
    persist({...thread,context,turns});
  },[verified,thread,changed,review,pending]);
  function replayable(turn:Turn) {
    if(turn.pending?.source.version===version()) return turn.pending;
    if(turn.residual?.source.version===version()) return turn.residual;
    const original=turn.proposal;
    if(original && (original.source.version===version() ||
      (verified && verified.doc===instance.current?.state.doc && original.fingerprint===verified.hash)))
      return original;
  }
  function record(index:number,patch:Partial<Turn>,context=thread?.context) {
    if(thread) persist({...thread,context,turns:thread.turns.map((item,i)=>i===index?{...item,...patch}:item)});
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
    if(proposal.insert) return thread?.context?.source?.scope===source.scope?thread.context:undefined;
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
    const partial=accept ? !!next.proposal.changes.length : review.applied;
    let nextContext=attachment;
    if(accept && review.proposal.draft) {
      // Continue with just the generated text. Never attach the surrounding
      // manuscript as a side effect of inserting a draft or an answer.
      const insert=review.proposal.insert;
      const from=insert?review.proposal.source.to:isBlank(review.doc)?1:review.doc.content.size+1;
      const to=insert?from+editor.state.doc.content.size-review.doc.content.size:editor.state.doc.content.size-1;
      const passage=selectedPassage(editor,version(),review.plan?.inserted??{from,to});
      nextContext={...passage,label:insert?"New passage":"Draft",passage:true,generated:true};
    } else if(accept && attachment?.source?.scope===review.proposal.source.scope) {
      nextContext=proposalContext(editor,next.proposal);
    }
    if(accept) lastAcceptance.current={chat:thread.id,index:review.turn,doc:next.doc,target:nextContext,
      decisions,scope:scopeKey(nextContext,thread.reference),partial};
    follow.current=true;
    record(review.turn,{
      pending:next.edits.length ? pendingProposal(next) : undefined,
      insertedScope:accept && review.proposal.draft ? scopeKey(nextContext,thread.reference) : undefined,
      outcome:partial?"Partially accepted":accept?"Accepted":next.edits.length?undefined:"Discarded",
      residual:partial?next.proposal:undefined,decisions,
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
      const checked=await prepareProposal(snapshot,{...proposal,source:{...proposal.source,version:version()}});
      if(controller.signal.aborted || editor.isDestroyed) return;
      if(editor.state.doc!==snapshot || version()!==checked.proposal.source.version) throw new Error();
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
    const target=proposal.insert?undefined:proposalContext(editor,proposal);
    if(!target) return fail("Choose the cursor again to continue.");
    // Explicitly reauthorise this source, without restoring a detached reference.
    persist({...thread,context:target});
    showReview({...review,authorizedScope:scopeKey(target,thread.reference)});
    fail("");
    focusMessage();
  }
  function submit() {
    const text=thread?.draft.trim();
    if(text && !attachment && !review && !starter && !thread?.reference &&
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
    if (!thread || !prompt || active.current || !editor || editor.isDestroyed) return;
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
    const editable=(!target && !blank) || cursor || review?.proposal.draft ? [] :
      spansFor(snapshot,source).map(span=>span.text);
    const scope=scopeKey(target,thread.reference);
    const history=recent(thread.turns,scope);
    const readOnly=/\b(feedback only|review only|(?:do not|don['’]t) (?:edit|rewrite|change)(?=\s*(?:[.!?,;]|$|(?:it|this|anything|the text|my draft)\b))|no edits)\b/i.test(prompt) ||
      prompt==="What assumptions have I left unexplained here?" || prompt==="Outline my main points in order. Where would a reader lose the thread?";
    const selectionTarget=!!target?.passage && !target.generated && !review?.proposal.draft;
    const structure=cursor?undefined:target && !blank && replaceable(snapshot,source)?"replace":"after";
    const only=target && snapshot.nodeAt(source.from);
    const mermaid=only?.type.name==="drawing" && source.to===source.from+only.nodeSize ?
      only.attrs.scene?.mermaid:undefined;
    const blockKind=only && source.to===source.from+only.nodeSize ?
      mermaid?"diagram":only.type.name==="mathBlock"?"math":only.type.name==="codeBlock"?"code":undefined:undefined;
    const keep:string[]=[];
    if(structure==="replace") snapshot.nodesBetween(source.from,source.to,(node,pos)=>{
      if(node.isText && node.marks.length) {
        const part=node.text!.slice(Math.max(0,source.from-pos),source.to-pos).trim();
        if(part) keep.push(part);
      }
    });
    const request={structure,blockKind,keep:keep.length?keep:undefined,userPrompt:prompt, sessionId:thread.id, currentDocument:cursor?undefined:mermaid??target?.text,editable,selection:selectionTarget,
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
      const response = await fetch((process.env.NEXT_PUBLIC_API_URL || "")+"/api/chat",{
        method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json",Accept:"application/x-ndjson"},
        body,
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        fail(response.status===429 ? "Assistant limit reached. Try again later." :
          response.status===400 || response.status===413 ? "Try a shorter prompt or attach a smaller passage." :
          response.status===502 ? "Couldn’t complete that request. "+retry :
          shortcut?"AI is offline. Try again later.":"AI is offline. Your prompt is saved here.");
        return;
      }
      const result = await readReply(response,value=>{if(!controller.signal.aborted)report(value);});
      if (controller.signal.aborted) return;
      const completed:Turn={...turn,kind:result.kind};
      let next:Review|undefined;
      if(result.kind==="blocks" || result.kind==="edit" || result.kind==="proofread" || result.kind==="draft" || result.kind==="insert") {
        if(readOnly) return fail("The assistant suggested changes when you asked for feedback. Try again for a review.");
        report("Preparing changes…");
        const hash=await fingerprint(snapshot);
        if(controller.signal.aborted) return;
        if(result.kind==="blocks") {
          if(cursor || !Array.isArray(result.blocks) || !["after","replace","format"].includes(result.placement) ||
            (result.placement==="replace" && structure!=="replace") ||
            (result.placement==="format" && !target) ||
            (review?.proposal.structure && result.placement!==review.proposal.structure.placement)) throw new Error();
          completed.draftLimits=draftLimits(prompt,review?thread.turns[review.turn].draftLimits:undefined);
          completed.proposal={source,changes:[],passage:target?.passage,fingerprint:hash,
            draft:blockText(result.blocks),structure:{placement:result.placement,blocks:result.blocks}};
          if(result.blocks.some((b:{type:string})=>b.type==="diagram")) report("Drawing diagram…");
        } else if(result.kind==="draft" || result.kind==="insert") {
          if((result.kind==="insert")!==!!cursor || selectionTarget) throw new Error();
          if(typeof result.text!=="string" || !result.text.trim()) throw new Error();
          completed.draftLimits=draftLimits(prompt,review?thread.turns[review.turn].draftLimits:undefined);
          completed.proposal={source,changes:[],insert:!!cursor || review?.proposal.insert,passage:target?.passage,draft:result.text,fingerprint:hash};

        } else {
          if(!editable.length) throw new Error();
          const changes=result.changes.map(({id,text}:{id:number;text:string})=>({id,text,before:editable[id]}));
          completed.proposal={source,passage:target?.passage,changes,proofread:result.kind==="proofread",fingerprint:hash};

        }
        const checked=await prepareProposal(snapshot,completed.proposal);
        if(controller.signal.aborted) return;
        completed.reply=proposedText(checked);
        if(typeof result.explanation==="string") completed.explanation=result.explanation;
        if(editor.isDestroyed || editor.state.doc!==snapshot || version()!==source.version)
          completed.outcome="Draft changed";
        else next=checked;
      } else {
        // Legacy plain-text replies are always read-only.
        const reply=result.kind==="answer" || result.kind==="review" ? result.text :
          result.data?.finalDocument || result.finalDocument || result.state?.draft ||
          result.state?.review?.suggested_improvements?.join("\n");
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
      persist({...thread,context:chosen??attachment,skipDocument:thread.skipDocument || (!target && !blank && !review && !thread.reference),starter:undefined,turns:[...thread.turns,completed],draft:shortcut?thread.draft:""});
      if(next) startReview(next,thread.turns.length);
    } catch (error) {
      if (!controller.signal.aborted) fail(error instanceof BlockError?error.message:"Couldn’t get a response. "+retry);
    } finally { active.current=null; wait(undefined); report(""); }
  };
  // Once attached, the excerpt and suggestions follow the saved snapshot,
  // even if the writer moves the caret to a different paragraph.
  const passage = attachment ? (attachment.passage ?? attachment.label==="Selected text") : !!selection;
  const replacement = attachment && selection && (stale || selected.source?.from!==attachment.source?.from ||
    selected.source?.to!==attachment.source?.to);
  const scope=attachment ?? (selection ? selected : documentText);
  const words = scope.words ?? scope.text.trim().match(/\S+/g)?.length ?? 0;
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
  const ideas=passage ? passageIdeas : words ? draftIdeas : startIdeas;
  return <>
    {review && instance.current && reviewSlot.current && createPortal(
      <><ReviewBar key={review.turn} editor={instance.current} review={review} finish={finish}
        busy={!!pending} refine={focusMessage} undoDecision={review.decision?undoDecision:undefined}/>
      {notice && <p className="review-notice" role="status">{notice}</p>}</>,reviewSlot.current)}
    <button className="chat-scrim" aria-label="Dismiss assistant" onClick={close} tabIndex={-1}/>
    <aside ref={panel} className={"desk-chat"+(review && mobileChat?" refining":"")} aria-label="AI assistant">
      <header><Sparkles size={17}/>AI assistant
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
        {thread && !thread.turns.length && !pending && !offer && !attachment?.cursor && !stale && <div className="chat-welcome">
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
            <div className="reply" aria-live="polite">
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
                turn.kind==="blocks"?(turn.proposal.structure?.placement==="format"?"Suggested formatting":turn.proposal.structure?.placement==="replace"?"Suggested replacement":turn.proposal.structure?.blocks.length===1 && turn.proposal.structure.blocks[0].type==="diagram"?"Suggested diagram":"Suggested blocks"):turn.kind==="draft"?"Suggested draft":turn.kind==="proofread"?"Proofreading":"Suggested edit" : turn.outcome}
                {review?.turn===i && (turn.kind==="draft" ?
                  " · "+draftWords.toLocaleString()+(draftWords===1?" word":" words") :
                  review.edits.length>1?" · "+review.edits.length+" changes":"")}</span>
              {review?.turn!==i && (replayable(turn) ?
                <button className="review-link" disabled={!!pending} onClick={()=>reopen(turn,i)}>
                  {review?"Preview this version":turn.pending && replayable(turn)===turn.pending?"Resume review":turn.outcome?"Review again":"Review in editor"}
                </button> :
                !review && turn.outcome!=="Accepted" && <span>The draft changed. You can still compare the saved text.</span>)}
              <div hidden={review?.turn===i}><SavedDiff proposal={turn.proposal}/></div>
            </> : turn.options ? null : turn.reply ? <>{turn.kind==="review" && <span className="suggestion-label">Review</span>}<div className="assistant-prose"><Markdown skipHtml
                allowedElements={["p","strong","em","ol","ul","li","blockquote","code","pre","br","h1","h2","h3","h4"]}
                unwrapDisallowed>{turn.reply}</Markdown></div></> :
              <span role="status">{progress||"Thinking…"}</span>}</div>
            {turn.notes?.map((note,n)=><button key={n} className="review-note" disabled={!!review || turn.source?.version!==version()}
              onClick={()=>goToNote(turn,n)}>
              <strong><MapPin size={13}/>“{note.quote}”</strong>{note.comment}
            </button>)}
            <div className="response-actions">
            {turn.reply && <button className="bare-icon" title="Copy response" onClick={async()=>{
              try { await navigator.clipboard.writeText([turn.reply,...(turn.notes??[]).map(n=>"“"+n.quote+"” — "+n.comment)].join("\n\n"));copy(i);setTimeout(()=>copy(-1),1700); }
              catch {fail("Select the response to copy it.");}
            }}>{copied===i?<Check size={14}/>:<Copy size={14}/>}</button>}
            {!review && !pending && (!turn.outcome || turn.outcome==="Discarded") && i===thread.turns.length-1 && historyScope(turn)===scopeKey(attachment,thread.reference) && !stale &&
              <button className="bare-icon" title="Regenerate response" aria-label="Regenerate response" onClick={()=>void send(turn.prompt,true,undefined,turn.displayPrompt)}><RotateCcw size={14}/></button>}
            </div>
          </div>)}
      </div>
      {conflict && <p role="status">Chat changed in another tab. This copy is saved separately in Conversations.</p>}
      {saveError && <p role="alert">Couldn’t save chat in this browser.</p>}
      {error && <p role="alert">{error}</p>}
      {offer && !review && !attachment && !pending && <div className="context-offer">
        <span role="status">Include {selection?"the selected passage":"this document"} in this chat?</span>
        <div className="quick-refine">
          <button onClick={()=>{const target=context(); if(target.passage===!!selection) void send(undefined,false,target);}}>
            {selection?"Send with selection":"Send with document"}
          </button>
          <button onClick={()=>void send()}>Send without text</button>
        </div>
      </div>}
      {detached && <div className="quick-refine">
        <span>Local preview only</span>
        {!review.proposal.source.scope ? <button onClick={reattach}>Use saved suggestion</button> :
          !review.proposal.insert && <button onClick={reattach}>{review.proposal.passage?"Reattach passage":"Reattach document"}</button>}
      </div>}
      {review && !detached && !pending && <div className="quick-refine">
        {review.proposal.structure ? (review.proposal.structure.blocks.some(block=>block.type==="diagram") ?
          <button onClick={()=>void send("Simplify the diagram. Keep all the other blocks unchanged.")}>Simplify diagram</button> :
          <button onClick={()=>void send("Why did you choose this format?")}>Explain formatting</button>) :
        review.proposal.proofread?<button onClick={()=>void send("Why did you suggest these corrections?")}>Explain corrections</button>:<>
          <button onClick={()=>void send("Make it shorter.")}>Shorter</button>
          <button onClick={()=>void send("Make it sound more natural.")}>More natural</button>
        </>}
        <button onClick={()=>void send(original!.prompt,true,undefined,original!.displayPrompt)}><RotateCcw size={12}/>Try again</button>
      </div>}
      {!detached && <div className="chat-compose">
        {!review && attachment && <div className="attached-paper">
          <details key={attachment.source?.scope+":"+thread?.turns.length} open={!shared && (passage || !!attachment.cursor)}>
            <summary>
              {attachment.cursor ? <TextCursorInput size={14}/> : passage ? <Quote size={14}/> : <FileText size={14}/>}
              <span>{attachment.label}</span> · {words.toLocaleString()} {words===1?"word":"words"}
              <ChevronDown size={13}/>
            </summary>
            <blockquote><MathText text={attachment.cursor ? "…"+attachment.cursor.before.slice(-100)+"│"+attachment.cursor.after.slice(0,50) : attachment.preview ?? attachment.text} math={attachment.math}/></blockquote>
          </details>
          <button className="bare-icon" title="Remove context" aria-label="Remove context" disabled={!!pending}
            onClick={()=>{persist({...thread!,context:undefined,skipDocument:true}); fail(""); input.current?.focus();}}><X size={14}/></button>
          {replacement && <button className="replace-selection" disabled={!!pending} onClick={()=>{ draft(thread!.draft,context()); input.current?.focus(); }}>Use new selection</button>}
          {stale && !replacement && <small>Earlier text · {attachment.cursor?
            <button onClick={continueHere} disabled={!!pending}>Update cursor</button>:passage?"Select the passage again":
            <button onClick={()=>{ if(thread && !selection) draft(thread.draft,context()); }} disabled={!!pending}>Reattach document</button>}</small>}
        </div>}
        {thread?.reference && <button className="context-chip reference" title="Remove reference" disabled={!!pending || !!review}
          onClick={()=>persist({...thread,reference:undefined})}><BookOpen size={13}/><span>{thread.reference.label}</span><X size={12}/></button>}
        <textarea ref={input} rows={2} placeholder={review?"Refine this suggestion…":starterIndex!==undefined?topicHints[starterIndex]:attachment?.cursor?"How should the writing continue?":"Ask a question or request an edit…"} data-gramm="false" aria-label="Message" disabled={!thread}
          readOnly={!thread || !!pending} value={pending ? "" : thread?.draft||""} onChange={e=>draft(e.target.value)}
          onKeyDown={e=>{if (e.key==="Enter" && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault(); submit();}}}/>
        <div>
          {!review && <>
          {starter && <button className="context-chip" aria-label="Clear starter" title="Clear starter" disabled={!!pending}
            onClick={()=>{persist({...thread!,starter:undefined});input.current?.focus();}}><span>{starter[1]}</span><X size={12}/></button>}
          {!attachment && !!scope.text.trim() && <button className="context-chip" disabled={!thread || !!pending}
            title={selection?"Attach selected text":"Attach current document text"}
            onClick={()=>{if(thread) draft(thread.draft,context());}}>
            <Paperclip size={14}/><span>{selection ? "Attach selection" : "Attach document"}</span>
          </button>}
          {!selection && !attachment && !!words && <button className="bare-icon" disabled={!thread || !!pending} title="Continue writing at cursor" aria-label="Continue writing at cursor"
            onClick={continueHere}><TextCursorInput size={16}/></button>}
          <button className="bare-icon" disabled={!thread || !!pending} title="Reference another document" aria-label="Reference another document"
            onClick={()=>openOptions("reference")}><BookOpen size={16}/></button>
          </>}
          {pending ? <button className="send" title="Stop response" onClick={()=>active.current?.abort()}><Square size={13} fill="currentColor"/></button>
            : <button className="send" title="Send message" disabled={!thread?.draft.trim()} onClick={submit}><ArrowUp size={18}/></button>}
        </div>
      </div>}
      </>}
    </aside>
  </>;
}
