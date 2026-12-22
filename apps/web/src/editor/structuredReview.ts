import { Fragment, type Node } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import type { Block, Placement } from "../../../server/src/structured";
import { BlockError, checkedLatex, draftBlocks } from "./draftBlocks";
import type { Source } from "./Review";
import { leading, textStyle } from "./typography";

export type Structure = {placement:Placement; blocks:Block[]};
type Format = Extract<Block,{type:"format"}>;
type Range = {from:number;to:number};
export type BlockPlan = {blocks:Fragment; range:Range; inserted:Range};

function enclosing(doc:Node,source:Range) {
  const left=doc.resolve(source.from),right=doc.resolve(source.to);
  return {from:left.depth?left.before(1):source.from,to:right.depth?right.after(1):source.to};
}

// Replacing a whole block is safe only if its complete content was shared.
// A drawing loses its Mermaid source on the first manual Excalidraw edit.
export function replaceable(doc:Node,source:Range) {
  const {from,to}=enclosing(doc,source);
  if(from===to || source.from===source.to) return false;
  const fragment=doc.content.cut(from,to);
  const only=fragment.childCount===1?fragment.firstChild:null;
  if(only?.type.name==="drawing") return !!only.attrs.scene?.mermaid;
  if(only?.type.name==="mathBlock") return true;
  if(only?.type.name==="codeBlock") return source.from<=from+1 && source.to>=to-1;
  let ok=true;
  fragment.forEach((block,pos)=>{
    if(!["paragraph","heading"].includes(block.type.name)) ok=false;
    block.forEach((node,offset)=>{
      const start=from+pos+offset+1;
      if(start>=source.to || start+node.nodeSize<=source.from) return;
      if(!node.isText || node.marks.some(mark=>mark.type.name==="code")) ok=false;
    });
  });
  return ok && (!!only || (source.from<=from+1 && source.to>=to-1));
}

export function blockText(blocks:Block[]) {
  return blocks.map(block=>{
    switch(block.type) {
      case "format": {
        const {type,quote,...styles}=block;
        const description=Object.entries(styles).map(([key,value])=>
          key.replace(/([A-Z])/g," $1").toLowerCase()+" "+(typeof value==="boolean"?(value?"on":"off"):value)).join(", ");
        return quote?"“"+quote+"” — "+description:description;
      }
      case "math": return "$$"+block.text+"$$";
      case "diagram": case "code": return "```"+(block.type==="diagram"?"mermaid":block.language??"")+"\n"+block.text+"\n```";
      case "checklist": return block.items.map(i=>"- ["+(i.checked?"x":" ")+"] "+i.text).join("\n");
      case "divider": return "---";
      case "markdown": return block.text;
      default: throw new BlockError("Unsupported writing block.");
    }
  }).join("\n\n");
}

function matchQuote(doc:Node,source:Range,quote:string) {
  const matches:Range[]=[];
  doc.nodesBetween(source.from,source.to,(node,pos)=>{
    if(!node.isTextblock || source.to<=pos+1 || source.from>=pos+node.nodeSize-1) return;
    const start=Math.max(source.from,pos+1);
    const text=doc.textBetween(start,Math.min(source.to,pos+node.nodeSize-1),"","\uFFFC");
    for(let i=quote?text.indexOf(quote):-1;i>=0 && matches.length<2;i=text.indexOf(quote,i+1))
      matches.push({from:start+i,to:start+i+quote.length});
    return false;
  });
  if(matches.length!==1) throw new BlockError("I couldn’t match the exact phrase. Select it and try again.");
  return matches[0];
}

// Apply formatting to the local nodes. No replacement text, even for a
// whole-document style change. Preserve unrelated marks and protected nodes.
function formatted(doc:Node,source:Range,formats:Format[]) {
  const tr=new Transform(doc);
  const {schema}=doc.type;
  for(const style of formats) {
    const {from,to}=style.quote?matchQuote(doc,source,style.quote):source;
    const {heading,align,lineSpacing}=style;
    if((align && !["left","center","right","justify"].includes(align)) ||
      (lineSpacing && !leading.includes(lineSpacing)) ||
      (heading!==undefined && ![0,1,2,3].includes(heading))) throw new BlockError("Unsupported paragraph style.");
    tr.doc.nodesBetween(from,to,(node,pos,parent)=>{
      if(node.type.name==="codeBlock" || node.isAtom && !node.isText) return false;
      if(node.isTextblock && (heading!==undefined || align || lineSpacing)) {
        if(from>pos+1 || to<pos+node.nodeSize-1 || (heading!==undefined && parent?.type!==doc.type))
          throw new BlockError("Select whole paragraphs for a heading or alignment change.");
        const type=heading===undefined?node.type:heading?schema.nodes.heading:schema.nodes.paragraph;
        tr.setNodeMarkup(pos,type,{...node.attrs,level:heading||node.attrs.level,
          textAlign:align??node.attrs.textAlign,lineSpacing:lineSpacing??node.attrs.lineSpacing});
      }
      if(!node.isText || node.marks.some(m=>m.type.name==="code")) return;
      const start=Math.max(from,pos),end=Math.min(to,pos+node.nodeSize);
      for(const name of ["bold","italic","underline","strike","highlight","ink","fontFamily","fontSize"] as const) {
        const value=style[name];
        if(value===undefined) continue;
        if(value===false || value==="none") tr.removeMark(start,end,schema.marks[name]);
        else {
          if(value!==true && !textStyle(name,value)) throw new BlockError("That style isn’t available in the editor.");
          tr.addMark(start,end,schema.mark(name,value===true?null:{value}));
        }
      }
    });
  }
  if(tr.doc.eq(doc)) throw new BlockError("There’s no formatting change to apply.");
  const range=enclosing(doc,source);
  return {range,blocks:tr.doc.content.cut(range.from,range.to),inserted:source};
}

// Reuse local marks when converting rich prose to a new structure. This
// keeps link destinations local. An ambiguous or missing phrase must never
// result in attaching its link to a different word or silently losing it.
function preserveMarks(doc:Node,source:Source,content:Fragment) {
  const next=new Transform(doc.type.createChecked(null,content));
  doc.nodesBetween(source.from,source.to,(node,pos)=>{
    if(!node.isText || !node.marks.length) return;
    const quote=node.text!.slice(Math.max(0,source.from-pos),source.to-pos).trim();
    if(!quote) return;
    try {
      const {from,to}=matchQuote(next.doc,{from:0,to:content.size},quote);
      for(const mark of node.marks) {
        next.addMark(from,to,mark);
        if(!next.doc.rangeHasMark(from,to,mark)) throw new Error();
      }
    } catch {
      throw new BlockError("I couldn’t preserve the formatting of “"+quote.slice(0,60)+"”. Select a shorter passage or add new blocks below.");
    }
  });
  return next.doc.content;
}

async function makeBlock(doc:Node,block:Block,blank:boolean):Promise<Fragment> {
  const {schema}=doc.type;
  const {nodes}=schema;
  switch(block.type) {
    case "markdown": {
      // A model may put display math between two paragraphs instead of
      // splitting it into a dedicated math block. Keep its exact order.
      const parts=block.text.split(/^[ \t]*\$\$([^$]+?)\$\$[ \t]*$/gm);
      let content=Fragment.empty;
      parts.forEach((part,i)=>{
        if(i%2) content=content.append(Fragment.from(nodes.mathBlock.create({latex:checkedLatex(part,true)})));
        else if(part.trim()) content=content.append(draftBlocks(doc,part,blank,true));
      });
      return content;
    }
    case "math": return Fragment.from(nodes.mathBlock.create({latex:checkedLatex(block.text,true)}));
    case "code": {
      const language=block.language && /^[\w+#.-]{1,30}$/.test(block.language)?block.language:null;
      return Fragment.from(nodes.codeBlock.createChecked({language},schema.text(block.text)));
    }
    case "divider": return Fragment.from(nodes.horizontalRule.create());
    case "checklist": return Fragment.from(nodes.taskList.createChecked(null,block.items.map(item=>{
      const body=draftBlocks(doc,item.text,false,true);
      if(body.childCount!==1 || body.firstChild?.type!==nodes.paragraph) throw new BlockError("Use one line per task.");
      return nodes.taskItem.createChecked({checked:item.checked===true},body);
    })));
    case "diagram": {
      const code=block.text.trim();
      try {
        // Reject configuration, interactions, markup, entities, custom shapes,
        // styling and remote assets before Mermaid can create any DOM.
        if(code.length>5000 || code.split("\n").length>100 ||
          !/^(?:flowchart|graph|sequenceDiagram|stateDiagram-v2|classDiagram|erDiagram)\b/.test(code) ||
          /%%|@\{|<\/?[a-z!]|&(?:#|\w+;)|#\w+;|\b(?:click|href|link|links|callback|style|classDef|linkStyle|cssClass|image|icon|url)\s*[: (]|(?:https?|data|javascript):|\/\//i.test(code)) throw new Error();
        const {diagram}=await import("./assistantDiagram");
        return Fragment.from(nodes.drawing.create(await diagram(code)));
      } catch {
        throw new BlockError("I couldn’t make an editable diagram. Try a simpler flowchart with short labels. Your document is unchanged.");
      }
    }
    default: throw new BlockError("Unsupported writing block.");
  }
}

export async function buildPlan(doc:Node,source:Source,structure:Structure,blank:boolean):Promise<BlockPlan> {
  const {placement,blocks}=structure;
  if(!blocks.length || blocks.length>80 || blocks.filter(b=>b.type==="diagram").length>3)
    throw new BlockError("Try a shorter section with up to three diagrams.");
  if(placement==="format" && source.scope && blocks.every(b=>b.type==="format"))
    return formatted(doc,source,blocks);
  const bounds=enclosing(doc,source);
  const end=source.scope?bounds.to:doc.content.size;
  const range=blank?{from:0,to:doc.content.size}:placement==="after"?{from:end,to:end}:bounds;
  if(placement!=="after" && (placement!=="replace" || !source.scope || !replaceable(doc,source)))
    throw new BlockError("Select plain text to restructure it, or ask to add new blocks below.");
  let content=Fragment.empty;
  for(const block of blocks) content=content.append(await makeBlock(doc,block,blank));
  let inserted={from:range.from,to:range.from+content.size};
  if(placement==="replace") {
    const original=doc.nodeAt(range.from)!;
    const restricted:Record<string,string>={drawing:"diagram",mathBlock:"math",codeBlock:"code"};
    const required=restricted[original.type.name];
    if(required && (blocks.length!==1 || blocks[0].type!==required))
      throw new BlockError("Select just the block you want to revise, or add new content below.");
    if(!required) content=preserveMarks(doc,source,content);
    // Retain both sides of a partial paragraph and never send them back
    // as part of the generated passage.
    if(source.from>range.from+1 || source.to<range.to-1) {
      const left=original.content.cut(0,Math.max(0,source.from-range.from-1));
      const right=original.content.cut(Math.min(original.content.size,source.to-range.from-1));
      if(content.childCount===1 && content.firstChild?.type===doc.type.schema.nodes.paragraph) {
        const middle=content.firstChild.content;
        content=Fragment.from(original.copy(left.append(middle).append(right)));
        inserted={from:range.from+1+left.size,to:range.from+1+left.size+middle.size};
      } else {
        const before=left.size?Fragment.from(original.copy(left)):Fragment.empty;
        const after=right.size?Fragment.from(original.copy(right)):Fragment.empty;
        inserted={from:range.from+before.size,to:range.from+before.size+content.size};
        content=before.append(content).append(after);
      }
    }
  }
  if(!content.size || !doc.canReplace(doc.resolve(range.from).index(),doc.resolve(range.to).index(),content))
    throw new BlockError("These blocks don’t fit here. Choose a different passage.");
  return {blocks:content,range,inserted};
}
