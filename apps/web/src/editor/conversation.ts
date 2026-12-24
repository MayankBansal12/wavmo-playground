import type { Editor } from "@tiptap/react";
import { canInsert, spansFor, type Source, type Proposal, type Review } from "./Review";

export type Passage = {source?:Source; text:string; preview?:string; math?:string[]; words?:number};
export type Attachment = Passage & {label:string; generated?:boolean; passage?:boolean; cursor?:{before:string; after:string}};
export type Note = {id:number;quote:string;comment:string;replacement?:string};
export type Turn = {
  visualNotice?:string;
  optionFingerprint?:string; options?:string[]; optionRuns?:string[][]; selectedOption?:number; introduction?:string;
  draftLimits?:{maxWords?:number;verifyFacts:boolean};
  prompt:string; displayPrompt?:string; reply:string; kind?:"proposal"|"blocks"|"draft"|"edit"|"proofread"|"review"|"insert"|"answer";
  proposal?:Proposal; pending?:Proposal; residual?:Proposal; outcome?:"Undone"|"Accepted"|"Discarded"|"Draft changed"|"Partially accepted";
  explanation?:string; originScope?:string; insertedScope?:string; decisions?:string[]; scope?:string; notes?:Note[]; source?:Source;
};
export type Conversation = {
  skipDocument?:boolean; recovery?:string; id:string; turns:Turn[]; draft:string; starter?:number; context?:Attachment;
  reference?:{label:string; text:string; id:string};
};
export type Thread = Conversation & {revision?:string; archive?:Conversation[]; preferences?:string};

// Keep checks with the proposal, separate from the model's own prose.
export function draftLimits(prompt:string,previous?:Turn["draftLimits"]) {
  const limit=/\b(under|fewer than|less than|at most|no more than|up to|max(?:imum)?(?: of)?)\s+(\d{1,6})\s+words?\b/i.exec(prompt);
  const maxWords=limit?Number(limit[2])-Number(/^(under|fewer than|less than)$/i.test(limit[1])):previous?.maxWords;
  const verifyFacts=previous?.verifyFacts || /\b(?:do not|don['’]t|never) (?:invent|assume|make up|fabricate)\b/i.test(prompt);
  return {maxWords,verifyFacts};
}

export function fresh():Conversation {
  return {id:crypto.randomUUID(),turns:[],draft:""};
}

export function switchConversation(thread:Thread,next=fresh()):Thread {
  const {archive=[],preferences,revision,...previous}=thread;
  const rest=archive.filter(item=>item.id!==next.id);
  if(previous.turns.length || previous.draft || previous.context || previous.reference) rest.unshift(previous);
  return {...next,recovery:undefined,archive:rest,preferences,revision};
}

// A scope token is local only. Changing or removing an attachment starts
// a separate context, even if two selections have identical text.
export function scopeKey(context?:Attachment,reference?:Conversation["reference"],snapshot?:string) {
  return JSON.stringify([context?.source?.scope ?? (context?"legacy":"chat"),reference?.id,...(snapshot?[snapshot]:[])]);
}

// A decision is not permission. Derived prose belongs to the scope that
// generated it, or to the exact passage created by accepting that prose.
// Never use a legacy mutable scope as the authority for a generated turn.
export function historyScope(turn:Turn) {
  if(!turn.proposal?.draft) return turn.scope;
  return turn.insertedScope ?? turn.originScope;
}

export function restoreThread(saved:Thread):Thread {
  function restore(turn:Turn):Turn {
    if(!turn.proposal?.draft) return turn;
    // Early versions moved detached drafts into general chat on undo.
    // Missing provenance stays local until explicitly shared.
    const originScope=turn.originScope??crypto.randomUUID();
    return {...turn,originScope,scope:originScope};
  }
  return {...saved,turns:saved.turns.map(restore),
    archive:saved.archive?.map(chat=>({...chat,turns:chat.turns.map(restore)}))};
}

export function recent(turns:Turn[],scope:string) {
  // Carry planning turns only from the unscoped conversation that
  // generated this passage. Never import a detached passage or reference.
  const plan=turns.findIndex(t=>t.insertedScope===scope && t.originScope===scopeKey());
  return turns.filter((t,i)=>{
    return historyScope(t)===scope || (i<plan && t.scope===scopeKey() && !t.proposal);
  }).slice(-6).map(t=>({
    prompt:t.prompt.slice(0,2000),reply:[t.explanation,t.pending?t.pending.changes.map(c=>c.text).join("\n"):t.reply,...(t.notes??[]).map(note=>note.quote+" — "+note.comment)].filter(Boolean).join("\n").slice(0,4000),outcome:t.outcome,
    decisions:t.decisions?.slice(-12),
  }));
}

export function pendingProposal(review:Review):Proposal {
  const {proposal,doc,edits}=review;
  if(proposal.draft) return proposal;
  const spans=spansFor(doc,proposal.source);
  // Build the candidate from still-pending edits only. Accepted changes
  // already live in doc and rejected changes must not reappear.
  const changed=new Map<number,string>();
  for(const {id,offset,text,replacement} of edits.slice().reverse()) {
    const value=changed.get(id) ?? spans[id].text;
    changed.set(id,value.slice(0,offset)+replacement+value.slice(offset+text.length));
  }
  return {...proposal,changes:[...changed].reverse().map(([id,text])=>({id,text,before:spans[id].text}))};
}

export function refining(review:Review) {
  const proposal=pendingProposal(review);
  if(proposal.ops) return {kind:"proposal",ops:proposal.ops};
  if(proposal.structure) return {kind:"blocks",...proposal.structure};
  if(proposal.draft) return {kind:proposal.insert?"insert":"draft",draft:proposal.draft};
  return {kind:proposal.proofread?"proofread":"edit",changes:proposal.changes.map(({id,text})=>({id,text}))};
}

export function cursorContext(editor:Editor,version:string):Attachment|undefined {
  const {doc,selection}=editor.state;
  const pos=selection.to;
  if(!selection.empty || !canInsert(doc,pos)) return;
  const before=doc.textBetween(Math.max(0,pos-1200),pos,"\n"," ").slice(-1200);
  const after=doc.textBetween(pos,Math.min(doc.content.size,pos+300),"\n"," ").slice(0,300);
  return {label:"At cursor",text:before+"│"+after,cursor:{before,after},
    source:{version,from:pos,to:pos,scope:crypto.randomUUID()}};
}

export function noteRange(editor:Editor,source:Source,note:Note) {
  const span=spansFor(editor.state.doc,source)[note.id];
  if(!span || !note.quote) return;
  const offset=span.text.indexOf(note.quote);
  if(offset<0 || offset!==span.text.lastIndexOf(note.quote)) return;
  const from=span.from+offset;
  return {from,to:from+note.quote.length};
}

export async function readReply(response:Response,onProgress:(value:string)=>void) {
  if(!response.headers.get("content-type")?.includes("application/x-ndjson")) return response.json();
  const reader=response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer="",text="";
  try {
    while(true) {
      const chunk=await reader.read();
      if(chunk.done) throw new Error("Missing final response");
      buffer+=chunk.value;
      const lines=buffer.split("\n");
      buffer=lines.pop()!;
      for(const line of lines) {
        if(!line.trim()) continue;
        const event=JSON.parse(line);
        if(event.error) throw new Error("Assistant unavailable");
        if(event.result) return event.result;
        if(event.preparing) onProgress("Preparing changes…");
        if(typeof event.text==="string") onProgress(text+=event.text);
      }
    }
  } finally { await reader.cancel().catch(()=>{}); }
}
