import { Fragment, Slice, type Node } from "@tiptap/pm/model";
import type { Source } from "./Review";
import { plainText } from "./VersionHistory";
import { BlockError } from "./draftBlocks";
import { buildPlan, blockText, matchQuote, type BlockPlan } from "./structuredReview";
import { sharedTable,updateTable } from "./tablePlan";
import { grid } from "../../../server/src/table";
import { operations, validateOps, type Operation } from "../../../server/src/structured";

type Run={from:number;to:number;marks:readonly unknown[]};
type Range={from:number;to:number};
type Entry={
  start:number; end:number; range:Range; node:Node;
  data:{type:string;rows?:string[][];header?:boolean;content:(number|string)[];partial?:boolean;marked?:number[]};
};

// Build from the immutable request snapshot. All offsets, link destinations,
// hand-drawn scenes and unselected writing stay on the device.
export function documentMap(doc:Node,source:Source,runs:Run[]=[]) {
  const entries:Entry[]=[];
  if(!source.scope || source.from===source.to) return entries;
  let index=0;
  doc.nodesBetween(source.from,source.to,(node,start)=>{
    const end=start+node.nodeSize;
    const from=Math.max(start,source.from),to=Math.min(end,source.to);
    if(node.type.name==="table" && from===start && to===end) {
      try {
        const data=sharedTable(node,source.cells);
        if(!grid.safeParse(data.rows).success) throw new BlockError("Select a smaller range of cells.");
        entries.push({start,end,node,range:{from,to},data:{type:"table",content:[],...data,partial:source.cells?true:undefined}});
      } catch(error) {
        // Never expand a cell selection. A complex grid elsewhere in an
        // attached document must not prevent ordinary prose edits.
        if(source.cells || !(error instanceof BlockError)) throw error;
        entries.push({start,end,node,range:{from,to},data:{type:"protectedTable",content:[plainText(node.toJSON())]}});
      }
      return false;
    }
    const partial=from>start+1 || to<end-1;
    const type=node.type.name==="heading"?"h"+node.attrs.level:
      node.type.name==="drawing"?node.attrs.scene?.mermaid?"diagram":"protectedDrawing":node.type.name;
    const content:(number|string)[]=[],marked:number[]=[];
    let pos=from;
    function fixed(until:number) {
      if(until<=pos) return;
      const value=doc.textBetween(pos,until,"\n",leaf=>plainText(leaf.toJSON()));
      if(value) content.push(value);
    }
    if(type==="diagram") content.push(node.attrs.scene.mermaid);
    else if(!partial && !node.isTextblock && (node.isLeaf || !["blockquote","orderedList","bulletList","taskList"].includes(type)))
      content.push(plainText(node.toJSON()));
    else {
      while(index<runs.length && runs[index].from<to) {
        const run=runs[index];
        fixed(run.from);
        if(run.marks.length) marked.push(index);
        content.push(index++);
        pos=run.to;
      }
      fixed(to);
    }
    entries.push({start,end,node,range:{from,to},data:{type,content,partial:partial||undefined,marked:marked.length?marked:undefined}});
    return false;
  });
  return entries;
}

export function operationText(ops:Operation[]) {
  return ops.map(op=>{
    switch(op.op) {
      case "edit":return op.text;
      case "table":return op.steps.map(step=>step.action==="set"?
        "Row "+step.row+", column "+step.column+" → "+step.text:step.action).join(", ");
      case "move":return "Move passage";
      case "format":{
        const {op:_,id,to,...style}=op;
        return blockText([{type:"format",...style}]);
      }
      default:return blockText(op.blocks)||"Remove passage";
    }
  }).join("\n\n");
}

const invalid="I couldn’t place these changes safely. Select the exact passage and try again.";
const nameOf=(item:Entry)=>{
  if(item.data.type==="table") return "the table";
  if(item.data.type==="diagram") return "the diagram";
  if(item.data.type==="mathBlock") return "the equation";
  if(item.data.type==="codeBlock") return "the code";
  const label=item.node.textBetween(Math.max(0,item.range.from-item.start-1),
    Math.min(item.node.content.size,item.range.to-item.start-1)," ").trim();
  return label?"“"+label.slice(0,42)+(label.length>42?"…":"")+"”":"the selected block";
};
export type Patch=BlockPlan & {tableBefore?:Node;reordered?:boolean;style?:boolean;summary:string};

export async function prepareOperations(doc:Node,source:Source,ops:Operation[],blank:boolean) {
  const entries=documentMap(doc,source);
  const cursor=!!source.scope && source.from===source.to;
  validateOps(operations.parse(ops),entries.map(e=>e.data),cursor);
  const entry=(id:string)=>entries[Number(id.slice(1))-1];
  const patches:Patch[]=[];
  const formats=new Map<string,Extract<Operation,{op:"format"}>[]>();
  for(const op of ops) {
    if(op.op==="format") {
      const key=op.id+"-"+(op.to??op.id);
      formats.set(key,[...(formats.get(key)??[]),op]);
    }
  }
  for(const op of ops) {
    if(source.cells && op.op!=="table") throw new BlockError("Select the entire table to change its structure.");
    if(op.op==="table") {
      const {node,start,end}=entry(op.id);
      const updated=updateTable(doc,node,op.steps,source.cells);
      if(node.eq(updated)) throw new BlockError("Those cells already match the suggestion.");
      const removed=op.steps.some(s=>s.action==="deleteRow" || s.action==="deleteColumn");
      const reordered=op.steps.some(s=>s.action==="sort" || s.action==="transpose" ||
        ((s.action==="addRow" || s.action==="addColumn") && s.after!==undefined));
      const descriptions=op.steps.map(step=>({
        set:"Edit cells",style:"Format cells",layout:"Format table",summary:"Add summary row",sort:"Sort rows",
        transpose:"Transpose table",deleteRow:"Delete row",deleteColumn:"Delete column",addRow:"Add row",
        addColumn:"Add column",highest:"Highlight highest value",percent:"Calculate shares",
      })[step.action]);
      patches.push({summary:[...new Set(descriptions)].join(" · "),style:!removed,tableBefore:removed?undefined:node,reordered,
        range:{from:start,to:end},inserted:{from:start,to:start+updated.nodeSize},blocks:Fragment.from(updated)});
      continue;
    }
    if(op.op==="insert" || op.op==="move") {
      const anchor=op.after==="end"?entries.at(-1):entry(op.after);
      const pos=cursor?source.from:blank?0:op.after==="start"?entries[0]?.start??doc.content.size:anchor?.end??doc.content.size;
      const location=cursor?"at the cursor":op.after==="start" && entries.length?"before "+nameOf(entries[0]):
        anchor?"after "+nameOf(anchor):blank?"on this page":"at the end";
      if(op.op==="move") {
        const first=entry(op.id),last=entry(op.to??op.id);
        if(first.data.partial || last.data.partial || (pos>=first.start && pos<=last.end)) throw new BlockError(invalid);
        const blocks=doc.content.cut(first.start,last.end);
        const summary="Move "+nameOf(first)+" "+location;
        patches.push({summary,blocks,range:{from:pos,to:pos},inserted:{from:pos,to:pos+blocks.size}},
          {summary:"",range:{from:first.start,to:last.end},blocks:Fragment.empty,inserted:{from:first.start,to:first.start}});
        continue;
      }
      const plan=await buildPlan(doc,{...source,from:pos,to:pos},{placement:"after",blocks:op.blocks},blank);
      // A pinned cursor may split one paragraph, never replace its contents.
      if(cursor && !blank) {
        const point=doc.resolve(pos);
        if(point.depth!==1 || point.parent.type.name!=="paragraph") throw new BlockError(invalid);
        const {parent,parentOffset}=point;
        const left=parentOffset?Fragment.from(parent.cut(0,parentOffset)):Fragment.empty;
        const right=parentOffset<parent.content.size?Fragment.from(parent.cut(parentOffset)):Fragment.empty;
        plan.range={from:point.before(1),to:point.after(1)};
        const from=plan.range.from+left.size;
        plan.inserted={from,to:from+plan.blocks.size};
        plan.blocks=left.append(plan.blocks).append(right);
      }
      const kind=op.blocks.length===1?op.blocks[0].type:"draft";
      patches.push({...plan,summary:"Add "+(kind==="markdown"?"text":kind)+" "+location});
      continue;
    }
    const first=entry(op.id),last=entry("to" in op && op.to || op.id);
    const range={from:first.range.from,to:last.range.to};
    if(op.op==="format") {
      const group=formats.get(op.id+"-"+(op.to??op.id))!;
      if(group[0]!==op) continue;
      // Inline edits and styling within the same paragraph share a
      // single preview. Mark changes do not shift text positions.
      if(first===last && ops.some(other=>other.op==="edit" && other.id===op.id)) continue;
      const plan=await buildPlan(doc,{...source,...range},{placement:"format",blocks:group.map(({op,id,to,...attrs})=>({type:"format",...attrs}))},false);
      patches.push({...plan,style:true,summary:"Format "+nameOf(first)});
      continue;
    }
    const exact=op.quote?matchQuote(doc,range,op.quote):range;
    const blocks=op.op==="edit"?[{type:"markdown" as const,text:op.text}]:op.blocks;
    if(!blocks.length) {
      if(op.quote || first.data.partial || last.data.partial || doc.content.cut(first.start,last.end).content.some(n=>!["heading","paragraph"].includes(n.type.name) || n.content.content.some(c=>!c.isText || c.marks.length)))
        throw new BlockError(invalid);
      patches.push({summary:"Remove "+nameOf(first),range:{from:first.start,to:last.end},blocks:Fragment.empty,inserted:{from:first.start,to:first.start}});
      continue;
    }
    if(op.op==="edit" && !["paragraph","h1","h2","h3"].includes(first.data.type)) throw new BlockError(invalid);
    let base=doc;
    const styles=op.op==="edit" && formats.get(op.id+"-"+op.id);
    if(styles) {
      const style=await buildPlan(doc,{...source,...range},{placement:"format",
        blocks:styles.map(({op,id,to,...attrs})=>({type:"format",...attrs}))},false);
      base=doc.replace(style.range.from,style.range.to,new Slice(style.blocks,0,0));
    }
    const plan=await buildPlan(base,{...source,...exact},{placement:"replace",blocks},false);
    patches.push({...plan,summary:(styles?"Format and replace ":"Replace ")+(op.quote?"“"+op.quote.slice(0,48)+"”":nameOf(first))});
  }
  patches.sort((a,b)=>a.range.from-b.range.from || a.range.to-b.range.to);
  for(let i=1;i<patches.length;i++) {
    const prev=patches[i-1].range,cur=patches[i].range;
    if(cur.from<prev.to || cur.from===prev.from && cur.to===prev.to) throw new BlockError("Those edits overlap. Try a single change to that section.");
  }
  return patches;
}
