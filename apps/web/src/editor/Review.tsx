import { Ink } from "@/components/Ink";
import { Extension, type Editor } from "@tiptap/core";
import { Transform } from "@tiptap/pm/transform";
import { plainText } from "./VersionHistory";
import { closeHistory } from "@tiptap/pm/history";
import { DOMSerializer, Fragment, Slice, type Mark, type Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { diffWordsWithSpace } from "diff";
import { Check, CheckCheck, ChevronDown, ChevronUp, Eye, MessageSquare, Undo2, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import type { Operation } from "../../../server/src/structured";
import { documentMap, operationText, prepareOperations, type Patch } from "./documentMap";
import { updateTable, type CellRange } from "./tablePlan";
import { buildPlan, type Structure, type BlockPlan } from "./structuredReview";
import { renderMath, svgDataUrl } from "./render";
import { draftBlocks } from "./draftBlocks";
import "./review.css";

export type Source = { cells?:CellRange; version:string; scope?:string; from:number; to:number };
type Span = { from:number; to:number; text:string; marks:readonly Mark[] };
type Change = { id:number; text:string; before:string };
export type Proposal = { parent?:{source:Source;passage?:boolean}; ops?:Operation[]; structure?:Structure; source:Source; changes:Change[]; draft?:string; insert?:boolean; passage?:boolean; proofread?:boolean; fingerprint?:string };
type Edit = Span & { cell?:{r:number;c:number}; id:number; offset:number; replacement:string; draft?:boolean };
export type Review = { patches?:Patch[]; doc:Node; edits:Edit[]; proposal:Proposal; blocks?:Fragment; plan?:BlockPlan };

// Undo produces a fresh revision ID. Only allow replay if the full rich
// document, including marks and non-text nodes, matches the saved source.
export async function fingerprint(doc:Node) {
  const data=new TextEncoder().encode(JSON.stringify(doc.toJSON()));
  const bytes=await crypto.subtle.digest("SHA-256",data);
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export function isBlank(doc:Node) {
  return doc.childCount===1 && doc.firstChild?.type.name==="paragraph" && !doc.firstChild.content.size;
}
type Mode = "Original" | "Proposed";

// Only text runs get IDs. The model never controls a document position,
// node, link destination or mark. Clip both ends to the exact selection.
export function spansFor(doc:Node,{from,to}:Source) {
  const spans:Span[]=[];
  if(from<0 || to>doc.content.size || from>=to) return spans;
  if(isBlank(doc))
    return [{from:1,to:1,text:"",marks:[]}];
  doc.nodesBetween(from,to,(node,pos,parent)=>{
    if(node.type.name==="table" && from<=pos && to>=pos+node.nodeSize) return false;
    if(node.isAtom && !node.isText) return false;
    if(!node.isText || !parent || !["paragraph","heading"].includes(parent.type.name) ||
      node.marks.some(mark=>mark.type.name==="code")) return;
    const start=Math.max(from,pos), end=Math.min(to,pos+node.nodeSize);
    const text=node.text!.slice(start-pos,end-pos);
    if(text.trim()) spans.push({from:start,to:end,text,marks:node.marks});
  });
  return spans;
}

export function canInsert(doc:Node,pos:number) {
  if(pos<0 || pos>doc.content.size) return false;
  const point=doc.resolve(pos);
  return point.parent.type.name==="paragraph" &&
    !point.marks().some(m=>m.type.name==="code" && point.nodeAfter?.marks.some(mark=>mark.eq(m)));
}

// Only independent cell replacements can be split. Sorting, calculations
// and structural changes depend on the order and contents of the whole grid.
function cellReview(doc:Node,proposal:Proposal,patch:Patch):Review|undefined {
  const op=proposal.ops?.[0],table=patch.tableBefore;
  if(!table || proposal.ops?.length!==1 || op?.op!=="table") return;
  const edits:Edit[]=[];
  const {top=0,left=0}=proposal.source.cells??{};
  for(const [id,step] of op.steps.entries()) {
    if(step.action!=="set") return;
    const r=top+step.row-1,c=left+step.column-1;
    if(edits.some(e=>e.cell?.r===r && e.cell.c===c)) return;
    const text=table.child(r).child(c).textContent;
    if(text!==step.text) edits.push({...patch.range,id,cell:{r,c},offset:0,marks:[],draft:true,text,replacement:step.text});
  }
  if(edits.length) return {doc,proposal,patches:[patch],plan:patch,blocks:patch.blocks,edits};
}

export async function prepareProposal(doc:Node,proposal:Proposal):Promise<Review> {
  if(proposal.ops) {
    if(proposal.source.scope && proposal.source.from===proposal.source.to && !canInsert(doc,proposal.source.from))
      throw new Error("Choose a paragraph");
    const patches=await prepareOperations(doc,proposal.source,proposal.ops,isBlank(doc));
    const preview=new Transform(doc);
    for(const {range,blocks} of [...patches].reverse()) preview.replace(range.from,range.to,new Slice(blocks,0,0));
    preview.doc.check();
    const first=patches.find(p=>p.blocks.size)??patches[0];
    const cells=cellReview(doc,proposal,first);
    if(cells) return cells;
    return {doc,proposal,patches,blocks:first.blocks,plan:first,edits:[{...first.range,id:0,offset:0,marks:[],draft:true,
      text:"",replacement:patches.map(p=>p.summary).filter(Boolean).join(". ")}]};
  }
  if(!proposal.structure) return prepareReview(doc,proposal);
  const plan=await buildPlan(doc,proposal.source,proposal.structure,isBlank(doc));
  return {doc,proposal,blocks:plan.blocks,plan,edits:[{...plan.range,id:0,offset:0,marks:[],draft:true,
    // A partial selection can have private text on both sides in plan.blocks.
    // Decisions enter chat history, so use only the candidate itself.
    text:"",replacement:proposal.draft!}]};
}

// ProseMirror reuses immutable nodes when a different paragraph changes.
// Rebind request-local IDs only when the exact target nodes still exist.
// Text equality alone could silently target a duplicate paragraph.
export function rebaseProposal(review:Pick<Review,"doc"|"proposal">,current:Node,version:string):Proposal|undefined {
  const {proposal,doc}=review;
  const {source:old,ops,changes}=proposal;
  if(!old.scope || old.from===old.to || proposal.parent || proposal.insert ||
    (!ops && !changes.length) || isBlank(doc)) return;
  const before=documentMap(doc,old);
  const nodes=current.content.content;
  const starts:number[]=[];
  current.forEach((_,start)=>starts.push(start));
  const locate=(i:number)=>{
    const node=before[i]?.node;
    if(!node) return -1;
    const pos=nodes.indexOf(node);
    return pos>=0 && nodes.lastIndexOf(node)===pos?pos:-1;
  };
  const source={...old,version,to:current.content.size};
  if(proposal.passage) {
    const first=locate(0);
    if(first<0 || before.some((e,i)=>e.node!==nodes[first+i])) return;
    const shift=starts[first]-before[0].start;
    source.from+=shift;
    source.to=old.to+shift;
    return {...proposal,source};
  }
  if(old.from!==0 || old.to!==doc.content.size || old.cells) return;
  if(ops) {
    const updated:Operation[]=[];
    for(const op of ops) {
      if(op.op==="move" || op.op==="insert") return;
      const start=Number(op.id.slice(1))-1;
      const end="to" in op && op.to?Number(op.to.slice(1))-1:start;
      const index=locate(start);
      if(index<0 || before.slice(start,end+1).some((e,i)=>nodes[index+i]!==e.node)) return;
      updated.push({...op,id:"b"+(index+1),...("to" in op && op.to?{to:"b"+(index+end-start+1)}:{})});
    }
    return {...proposal,ops:updated,source};
  }
  const spans=spansFor(doc,old),newSpans=spansFor(current,source);
  const updated:Change[]=[];
  for(const change of changes) {
    const span=spans[change.id];
    const i=doc.resolve(span.from).index(0),index=locate(i);
    if(index<0) return;
    const pos=starts[index]+span.from-before[i].start;
    const id=newSpans.findIndex(s=>s.from===pos && s.text===change.before);
    if(id<0) return;
    updated.push({...change,id});
  }
  return {...proposal,changes:updated,source};
}

export function prepareReview(doc:Node,proposal:Proposal):Review {
  if(proposal.structure) throw new Error("Expected a prepared block proposal");
  if(proposal.draft!==undefined) {
    if(!proposal.draft.trim()) throw new Error();
    const from=proposal.insert?proposal.source.to:isBlank(doc)?1:doc.content.size;
    if(proposal.insert && !canInsert(doc,from)) throw new Error("Choose a paragraph");
    const replacement=proposal.draft.replace(/\r\n?/g,"\n");
    const blocks=proposal.insert?undefined:draftBlocks(doc,replacement,isBlank(doc));
    return {doc,proposal,blocks,edits:[{from,to:from,text:"",marks:proposal.insert?doc.resolve(from).marks().filter(m=>!["link","code"].includes(m.type.name)):[],id:0,offset:0,
      draft:true,replacement}]};
  }
  const spans=spansFor(doc,proposal.source);
  const edits:Edit[]=[];
  const seen = new Set<number>();
  if(!Array.isArray(proposal.changes)) throw new Error();
  for(const {id,text,before} of proposal.changes) {
    const span=spans[id];
    if(!Number.isInteger(id) || !span || before!==span.text || seen.has(id) || typeof text!=="string" ||
      !text.trim() || (span.text && /[\r\n]/.test(text))) throw new Error();
    seen.add(id);
    if(span.text===text) continue;
    // Each independent correction gets its own controls, even within a
    // single paragraph or mark. Adjacent deletion/insertion is one edit.
    let offset=0;
    let current:Edit|undefined;
    for(const part of partsFor(before,text.replace(/\r\n?/g,"\n"),proposal.proofread)) {
      if(part.added || part.removed) {
        if(!current) {
          const from=span.from+offset;
          current={id,offset,from,to:from,marks:span.marks,text:"",replacement:"",draft:!span.text};
          edits.push(current);
        }
        if(part.added) current.replacement+=part.value;
        else {
          current.text+=part.value;
          current.to+=part.value.length;
        }
      } else current=undefined;
      if(!part.added) offset+=part.value.length;
    }
  }
  if(!edits.length) throw new Error();
  return {doc,proposal,edits:edits.sort((a,b)=>a.from-b.from || a.id-b.id)};
}

// Render the complete reviewed scope for the clipboard. Mark boundaries
// are not line breaks, and unchanged text still belongs to the sentence.
export function proposedText(review:Review) {
  const {doc,edits,proposal}=review;
  if(proposal.draft) return proposal.draft;
  const tr=new Transform(doc);
  for(const edit of [...edits].reverse()) {
    if(edit.replacement) tr.replaceWith(edit.from,edit.to,doc.type.schema.text(edit.replacement,edit.marks));
    else tr.delete(edit.from,edit.to);
  }
  const {from,to}=proposal.source;
  return plainText(tr.doc.cut(from,to+tr.doc.content.size-doc.content.size).toJSON());
}

type Preview = DecorationSet;
const previewKey = new PluginKey<Preview|null>("assistantPreview");
export const SuggestionPreview = Extension.create({
  name:"assistantPreview",
  addProseMirrorPlugins() {
    return [new Plugin<Preview|null>({
      key:previewKey,
      state:{
        init:()=>null,
        apply:(tr,previous)=>tr.docChanged ? null :
          tr.getMeta(previewKey)===undefined ? previous : tr.getMeta(previewKey),
      },
      props:{
        decorations:state=>previewKey.getState(state),
      },
    })];
  },
});

// Avoid alternating red and green for every word of a wholesale rewrite.
// Bound the diff cost for long spans and fall back to the complete pair.
function partsFor(text:string,replacement:string,proofread=false) {
  const parts=diffWordsWithSpace(text,replacement,{maxEditLength:300});
  if(!parts || !parts.some(p=>!p.added && !p.removed && /[\p{L}\p{N}]/u.test(p.value)))
    return [{removed:true,added:false,value:text},{added:true,removed:false,value:replacement}];

  // Join a moved word to its other occurrence. Only the intervening
  // words belong to that decision, not every sentence in the text run.
  const moves=new Map<string,{first:number;last:number;added:boolean;removed:boolean}>();
  parts.forEach(({added,removed,value},i)=>{
    const word=value.trim();
    if((!added && !removed) || !word) return;
    // A short move may be embedded in a longer removal when the diff
    // aligns on a repeated word instead of the surrounding phrase.
    for(const key of new Set([word,...(word.match(/[\p{L}\p{N}]{3,}/gu)??[])])) {
      const move=moves.get(key)??{first:i,last:i,added:false,removed:false};
      move.added ||= added;
      move.removed ||= removed;
      move.last=i;
      moves.set(key,move);
    }
  });
  const ends=new Map<number,number>();
  for(const move of moves.values()) {
    if(!move.added || !move.removed) continue;
    // An article removed from one sentence and corrected in the next
    // does not make the two proofreading decisions dependent.
    if(parts.slice(move.first+1,move.last).some(p=>!p.added && !p.removed && /[.!?。！？]/u.test(p.value))) continue;
    ends.set(move.first,Math.max(move.last,ends.get(move.first)??0));
  }
  let joinedUntil=-1;
  // An unchanged space between two rewritten words belongs to the phrase.
  // Splitting there can produce broken sentences on partial acceptance.
  const result:{added:boolean;removed:boolean;value:string}[]=[];
  let before="",after="";
  function flush() {
    if(before) result.push({removed:true,added:false,value:before});
    if(after) result.push({removed:false,added:true,value:after});
    before=after="";
  }
  for(const [i,part] of parts.entries()) {
    joinedUntil=Math.max(joinedUntil,ends.get(i)??-1);
    if(part.added) after+=part.value;
    else if(part.removed) before+=part.value;
    else if(i<joinedUntil) {
      before+=part.value;
      after+=part.value;
    }
    else if((before || after) && !part.value.trim() && i+1<parts.length &&
      // Two independent spelling replacements can be reviewed separately.
      // A nearby insertion/deletion (e.g. "can not" → "cannot") cannot.
      (!proofread || !before || !after || !parts[i+1].removed || !parts[i+2]?.added)) {
      before+=part.value;
      after+=part.value;
    } else {
      flush();
      result.push(part);
    }
  }
  flush();
  // Reworked paragraphs often move a subject or its explanation several
  // clauses away. Keep those edits together, but preserve typo-by-typo review.
  const decisions=result.filter((part,i)=>(part.added || part.removed) &&
    !(result[i-1]?.added || result[i-1]?.removed)).length;
  if(!proofread && decisions>=3 && Math.max(text.length,replacement.length)>=40)
    return [{removed:true,added:false,value:text},{added:true,removed:false,value:replacement}];
  return result;
}

export function SavedDiff({proposal}:{proposal:Proposal}) {
  const [open,setOpen]=useState(false);
  return <details className="saved-diff" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{proposal.ops?"View proposal":proposal.structure?.placement==="format"?"View formatting":proposal.structure?"View source":proposal.draft && !proposal.insert ? "View draft" : "View changes"}</summary>
    {open && (proposal.ops || proposal.structure?<pre>{proposal.draft}</pre>:proposal.draft ? proposal.insert ? <ins>{proposal.draft}</ins> :
      <div className="assistant-prose"><Markdown skipHtml
        allowedElements={["p","strong","em","ol","ul","li","blockquote","code","br","h1","h2","h3"]}
        unwrapDisallowed>{proposal.draft}</Markdown></div> :
      proposal.changes.map(({id,before,text})=><div key={id}>
        {partsFor(before,text,proposal.proofread).map((part,i)=>part.added ? <ins key={i}>{part.value}</ins> :
          part.removed ? <del key={i}>{part.value}</del> : part.value)}
      </div>))}
  </details>;
}

// Node views are interactive. Review uses inert renderers for the exact same
// fragment and formulas that will be inserted in the editor on acceptance.
function previewContent(doc:Node,blocks:Fragment) {
  const serializer=DOMSerializer.fromSchema(doc.type.schema);
  const math=(node:Node)=>{
    const display=node.type.name==="mathBlock";
    const el=document.createElement(display?"div":"span");
    el.className=display?"math-block":"math-inline";
    const content=document.createElement(display?"div":"span");
    content.className="math-render";
    content.innerHTML=renderMath(node.attrs.latex,display,"html");
    el.append(content);
    return el;
  };
  const safe=new DOMSerializer({...serializer.nodes,mathInline:math,mathBlock:math,
    drawing:node=>{
      const figure=document.createElement("figure");
      const img=document.createElement("img");
      img.alt="Drawing";
      img.src=svgDataUrl(node.attrs.svg);
      figure.className="drawing-node";
      figure.append(img);
      return figure;
    },
    htmlBlock:()=>["div",{},"[Interactive block]"],image:()=>["div",{},"[Image]"],
  },serializer.marks);
  const result=safe.serializeFragment(blocks);
  result.querySelectorAll("a").forEach(a=>a.removeAttribute("href"));
  result.querySelectorAll("input").forEach(input=>input.disabled=true);
  return result;
}

function preview({doc,edits,blocks,plan,proposal,patches}:Review,mode:Mode,active:number):Preview {
  const decorations:Decoration[]=[];
  const original=mode==="Original";
  if(patches) {
    if(original) return DecorationSet.empty;
    for(const patch of patches) {
      const {from,to}=patch.range;
      const hide=isBlank(doc) || patch.style || (patch.blocks.size &&
        (patch.inserted.from!==from || patch.inserted.to!==from+patch.blocks.size));
      if(from!==to) doc.nodesBetween(from,to,(node,pos)=>{
        const attrs=hide?{class:"ai-empty-source"}:{"data-edit":"0",class:node.isAtom?"ai-replaced-block":"ai-removed"};
        decorations.push(Decoration.node(pos,pos+node.nodeSize,attrs));
        return false;
      });
      if(patch.blocks.size) decorations.push(Decoration.widget(to,()=>{
        const el=document.createElement("div");
        if(edits.length===1) el.dataset.edit="0";
        el.className="ai-added ai-draft ai-target";
        el.setAttribute("aria-label",patch.summary);
        el.append(previewContent(doc,patch.blocks));
        if(patch.tableBefore) {
          const before=patch.tableBefore,after=patch.blocks.firstChild!;
          const layout=!before.sameMarkup(after);
          el.querySelectorAll("tr").forEach((row,r)=>{
            Array.from(row.cells).forEach((td,c)=>{
              const old=before.maybeChild(r)?.maybeChild(c);
              const cell=after.child(r).child(c);
              if(!layout && old?.eq(cell)) return;
              td.classList.add("ai-cell");
              const i=edits.findIndex(e=>e.cell?.r===r && e.cell.c===c);
              if(i>=0) {
                td.dataset.edit=String(i);
                td.classList.toggle("ai-current",i===active && edits.length>1);
              }
              if(!patch.reordered && old && old.textContent!==cell.textContent && old.textContent) {
                const removed=document.createElement("del");
                removed.textContent=old.textContent;
                td.prepend(removed);
              }
            });
          });
        }
        return el;
      },{side:-1}));
    }
    return DecorationSet.create(doc,decorations);
  }
  if(blocks) {
    if(original) return DecorationSet.empty;
    const blank=isBlank(doc);
    if(blank) decorations.push(Decoration.node(0,doc.content.size,{class:"ai-empty-source"}));
    else if(plan && plan.range.from!==plan.range.to) {
      if(proposal.structure?.placement==="format" ||
         plan.inserted.from!==plan.range.from || plan.inserted.to!==plan.range.from+plan.blocks.size) {
        doc.nodesBetween(plan.range.from,plan.range.to,(node,pos)=>{
          decorations.push(Decoration.node(pos,pos+node.nodeSize,{class:"ai-empty-source"}));
          return false;
        });
      } else {
        const {from,to}=proposal.source;
        decorations.push(Decoration.inline(from,to,{class:"ai-removed"}));
        doc.nodesBetween(from,to,(node,pos)=>{
          if(node.isAtom && node.isBlock)
            decorations.push(Decoration.node(pos,pos+node.nodeSize,{class:"ai-replaced-block"}));
        });
      }
    }
    decorations.push(Decoration.widget(blank?0:plan?.range.to??doc.content.size,()=>{
      const container=document.createElement("div");
      container.dataset.edit="0";
      container.className="ai-added ai-draft ai-clean";
      container.append(previewContent(doc,blocks));
      return container;
    },{side:-1}));
    return DecorationSet.create(doc,decorations);
  }
  edits.forEach(({from,to,marks,replacement,text},index)=>{
    const current=index===active && edits.length>1 ? " ai-current" : "";
    if(from!==to) {
      decorations.push(Decoration.inline(from,to,{"data-edit":String(index),
        class:original?"ai-original"+current:"ai-removed"+(replacement?"":current)}));
    }
    if(original || !replacement) return;
    decorations.push(Decoration.widget(to,()=>{
      const el=document.createElement("span");
      el.dataset.edit=String(index);
      el.className="ai-added"+current;
      el.textContent=replacement;
      if(text) el.title=(replacement?"Replaces “":"Removes “")+text.slice(0,180)+"”";
      return el;
    },{marks,side:-1}));
  });
  return DecorationSet.create(doc,decorations);
}

// Apply from the end so coordinates still refer to the reviewed document.
// A single decision moves only the later ranges. Dismissed edits remain
// available in the saved proposal, even after some changes were accepted.
export function decide(editor:Editor,review:Review,accept:boolean,index:number|undefined,version:()=>string) {
  const {doc,edits,proposal,blocks}=review;
  if((proposal.insert || (proposal.ops && proposal.source.scope && proposal.source.from===proposal.source.to)) && !canInsert(doc,proposal.source.to)) throw new Error("Choose a paragraph");
  const selected=index===undefined ? edits : [edits[index]];
  const pending=index===undefined ? [] : edits.filter((_,i)=>i!==index);
  const op=proposal.ops?.[0],patch=review.patches?.[0];
  if(pending.length && selected[0].cell && op?.op==="table" && patch?.tableBefore) {
    const {from,to}=patch.range;
    const table=accept?updateTable(doc,patch.tableBefore,[op.steps[selected[0].id]],proposal.source.cells):patch.tableBefore;
    const ops=[{...op,steps:pending.map(e=>op.steps[e.id])}];
    const updated=updateTable(doc,table,ops[0].steps,proposal.source.cells);
    if(accept) {
      editor.view.dispatch(closeHistory(editor.state.tr.replaceWith(from,to,table).setMeta("preventAutolink",true)));
      editor.view.dispatch(closeHistory(editor.state.tr));
    }
    const source={...proposal.source,version:version(),to:proposal.source.to+table.nodeSize-(to-from)};
    return cellReview(editor.state.doc,{...proposal,ops,source,draft:operationText(ops)},{
      ...patch,tableBefore:table,blocks:Fragment.from(updated),range:{from,to:from+table.nodeSize},
      inserted:{from,to:from+updated.nodeSize},
    })!;
  }
  if(!accept) return {...review,edits:pending};

  const {schema,tr}=editor.state;
  closeHistory(tr);
  tr.setMeta("preventAutolink",true);
  const changes=new Map(proposal.changes.map(change=>[change.id,{...change}]));
  for(const {from,to,marks,replacement,id,offset,draft,text} of [...selected].reverse()) {
    if(draft) {
      changes.clear();
      const blank=isBlank(doc);
      const paragraphs=blocks ?? Fragment.fromArray(replacement.split("\n").map(line=>
        schema.nodes.paragraph.create(proposal.insert?doc.resolve(from).parent.attrs:blank?doc.firstChild?.attrs:null,
          line?schema.text(line,marks):undefined)));
      if(review.patches) {
        for(const patch of [...review.patches].reverse()) tr.replace(patch.range.from,patch.range.to,new Slice(patch.blocks,0,0));
      } else if(review.plan) tr.replace(from,to,new Slice(review.plan.blocks,0,0));
      else if(proposal.insert) tr.replace(from,from,new Slice(paragraphs,1,1));
      else tr.replaceWith(blank?0:from,doc.content.size,paragraphs);
    } else {
      if(replacement) tr.replaceWith(from,to,schema.text(replacement,marks));
      else tr.delete(from,to);
      const change=changes.get(id)!;
      change.before=change.before.slice(0,offset)+replacement+change.before.slice(offset+text.length);
    }
  }
  const first=selected[0];
  // Lists and quotes end outside their last text block.
  tr.setSelection(review.plan ? Selection.near(tr.doc.resolve(review.patches ? tr.mapping.map(review.plan.range.from,1) : review.plan.inserted.to),-1) :
    first.draft && !proposal.insert ? Selection.atEnd(tr.doc) :
    TextSelection.create(tr.doc,tr.mapping.map(first.to)));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.dispatch(closeHistory(editor.state.tr));
  const delta=tr.doc.content.size-doc.content.size;
  const source={...proposal.source,version:version(),to:proposal.source.to+delta};
  // Source order resolves ties between the end of one marked run and
  // the beginning of the next, which share a ProseMirror position.
  const remaining=pending.map(edit=>edit.from<first.to || (edit.from===first.to && edit.id<first.id) ? edit : {...edit,
    from:edit.from+delta,to:edit.to+delta,offset:edit.offset+(edit.id===first.id?delta:0)});
  return {doc:editor.state.doc,edits:remaining,proposal:{source,parent:proposal.parent,passage:proposal.passage,proofread:proposal.proofread,changes:[...changes.values()].filter(c=>c.before!==c.text)}};
}

export function ReviewBar({editor,review,finish,refine,busy,undoDecision}:{
  editor:Editor;review:Review;refine:()=>void;busy:boolean;finish:(accept:boolean,index?:number)=>void;undoDecision?:()=>number;
}) {
  // A blank page has no original to compare. Show just the proposed prose.
  const firstDraft=!!review.proposal.draft && isBlank(review.doc);
  const [mode,setMode]=useState<Mode>("Proposed");
  const [position,jump]=useState(0);
  const [expanded,expand]=useState(false);
  const [typingHint,hint]=useState(false);
  useLayoutEffect(()=>{
    if(!typingHint) return;
    const timeout=setTimeout(()=>hint(false),4000);
    return ()=>clearTimeout(timeout);
  },[typingHint]);
  useLayoutEffect(()=>{
    if(mode!=="Proposed") return;
    const warn=(event:KeyboardEvent)=>{
      const target=event.target;
      if(target!==document.body && !(target instanceof window.Node && (bar.current?.contains(target) || editor.view.dom.contains(target)))) return;
      if(!event.metaKey && !event.ctrlKey && !event.altKey && event.key.length===1 && event.key!==" ") hint(true);
    };
    document.addEventListener("keydown",warn);
    return ()=>document.removeEventListener("keydown",warn);
  },[editor,mode]);
  const count=review.edits.length;
  const index=Math.min(position,count-1);
  const active=review.edits[index];
  const undoButton=undoDecision && <button className="undo-decision" title="Undo decision" aria-label="Undo decision"
    disabled={busy} onClick={()=>jump(undoDecision())}><Undo2 size={15}/></button>;
  const bar=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(editor.isDestroyed || count<2) return;
    const dom=editor.view.dom;
    const select=(e:MouseEvent)=>{
      const target=e.target instanceof Element && e.target.closest<HTMLElement>("[data-edit]");
      if(!target || !dom.contains(target)) return;
      const at=Number(target.dataset.edit);
      if(!Number.isInteger(at) || at<0 || at>=count) return;
      e.preventDefault();
      jump(at);
      expand(true);
      bar.current?.focus({preventScroll:true});
    };
    dom.addEventListener("click",select,true);
    return ()=>dom.removeEventListener("click",select,true);
  },[editor,count]);
  // useEditor copies isEditable into its options on rerender. A plugin-only
  // lock can stick after autosave, so explicitly restore the prior option.
  useLayoutEffect(()=>{
    if(editor.isDestroyed || mode==="Original") return;
    const editable=editor.options.editable;
    editor.setEditable(false,false);
    return ()=>{ if(!editor.isDestroyed) editor.setEditable(editable,false); };
  },[editor,mode]);
  useLayoutEffect(()=>{
    if(editor.isDestroyed || editor.state.doc!==review.doc) return;
    editor.view.dispatch(editor.state.tr.setMeta(previewKey,preview(review,mode,index)));
    return ()=>{
      if(!editor.isDestroyed && previewKey.getState(editor.state))
        editor.view.dispatch(editor.state.tr.setMeta(previewKey,null));
    };
  },[editor,review,index,mode]);
  useLayoutEffect(()=>{
    if(editor.isDestroyed) return;
    const cell=editor.view.dom.querySelector<HTMLElement>('.ai-cell[data-edit="'+index+'"]');
    if(cell) cell.scrollIntoView({block:"nearest",inline:"nearest"});
    const change=cell??editor.view.dom.querySelector<HTMLElement>('.ai-target')??editor.view.dom.querySelector<HTMLElement>('[data-edit="'+index+'"]');
    const pane=editor.view.dom.closest(".write-pane");
    if(!pane) return;
    // Original mode has no widget for newly inserted text.
    const line=change?.offsetWidth ? change.getBoundingClientRect() : editor.view.coordsAtPos(review.edits[index].from);
    if(!cell && review.edits[index].draft && mode!=="Original") {
      pane.scrollTop+=line.top-pane.getBoundingClientRect().top-24;
      return;
    }
    const bounds=pane.getBoundingClientRect();
    if(line.top<bounds.top+16 || line.bottom>bounds.bottom-16)
      pane.scrollTop+=line.top-bounds.top-bounds.height/3;
  },[editor,review,index,mode]);
  return <><section ref={bar} className="review-bar" tabIndex={-1} aria-label="Review suggestion" onKeyDown={event=>{
    if(event.nativeEvent.isComposing) return;
    if(undoDecision && !event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==="z") {
      event.preventDefault();
      event.stopPropagation();
      if(!busy) jump(undoDecision());
      return;
    }
    const accept=(event.metaKey || event.ctrlKey) && event.key==="Enter";
    if(!accept && event.key!=="Escape") return;
    event.preventDefault();
    event.stopPropagation();
    finish(accept);
  }}>
    <span className="review-announcement" role="status" aria-live="polite" aria-atomic="true">
      Change {index+1} of {count}. {active.text && "Remove “"+active.text+"”. "}{active.replacement && "Insert “"+active.replacement+"”."}
    </span>
    {!firstDraft && <button className="review-compare" aria-pressed={mode==="Original"}
      title={mode==="Proposed"?"Show original":"Show suggestion"} aria-label={mode==="Proposed"?"Show original":"Show suggestion"}
      onClick={()=>setMode(mode==="Proposed"?"Original":"Proposed")}>
      {mode==="Proposed"?<Eye size={16}/>:<Ink size={16}/>}
    </button>}
    {count>1 && <button className="review-count" aria-label="Review individual changes" aria-expanded={expanded}
      onClick={()=>expand(!expanded)}>{index+1}/{count}{expanded?<ChevronUp size={13}/>:<ChevronDown size={13}/>}</button>}
    {count>1 && <div className={"review-nav"+(expanded?" expanded":"")}>
      <button title="Previous change" aria-label="Previous change" onClick={()=>jump((index+count-1)%count)}><ChevronUp size={16}/></button>
      <span aria-live="polite">{index+1} / {count}</span>
      <button title="Next change" aria-label="Next change" onClick={()=>jump((index+1)%count)}><ChevronDown size={16}/></button>
      <button disabled={busy} className="reject-one" title="Reject change" aria-label="Reject change" onClick={()=>finish(false,index)}><X size={16}/><span>Reject</span></button>
      <button disabled={busy} className="apply-one" title="Apply change" aria-label="Apply change" onClick={()=>finish(true,index)}><Check size={16}/><span>Apply</span></button>
      {undoButton}
    </div>}
    {count===1 && undoButton}
    <div className="review-actions">
      <button className="mobile-refine" aria-label="Refine" title="Refine" onClick={refine}><MessageSquare size={15}/></button>
      <button disabled={busy} title={count>1?"Discard all (Esc)":"Discard (Esc)"} aria-label={count>1?"Discard all":"Discard"}
        aria-keyshortcuts="Escape" onClick={()=>finish(false)}>
        <X size={16}/><span>{count>1?"Discard all":"Discard"}</span>
      </button>
      <button disabled={busy} title={count>1?"Accept all (Ctrl or ⌘ + Enter)":"Accept (Ctrl or ⌘ + Enter)"} aria-label={count>1?"Accept all":"Accept"}
        aria-keyshortcuts="Control+Enter Meta+Enter" onClick={()=>finish(true)}>
        {count>1?<CheckCheck size={16}/>:<Check size={15}/>}<span>{count>1?"Accept all":"Accept"}</span>
      </button>
    </div>
  </section>
  {typingHint && mode==="Proposed" && <p className="review-notice" role="status">Accept or discard the suggestion to keep typing.</p>}</>;
}
