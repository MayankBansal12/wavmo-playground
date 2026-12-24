import katex from "katex";
import { Fragment, type Node } from "@tiptap/pm/model";
import { defaultMarkdownParser, MarkdownParser } from "prosemirror-markdown";

// Markdown parsing and Tiptap use different schemas. Only copy approved nodes
// and marks, never HTML, link targets or remote media from a model response.
const parser=new MarkdownParser(defaultMarkdownParser.schema,defaultMarkdownParser.tokenizer,{
  ...defaultMarkdownParser.tokens, softbreak:{node:"hard_break"},
});
type ParsedNode=ReturnType<typeof parser.parse>;
const nodes:Record<string,string>={
  horizontal_rule:"horizontalRule", paragraph:"paragraph", heading:"heading", blockquote:"blockquote", hard_break:"hardBreak",
  ordered_list:"orderedList", bullet_list:"bulletList", list_item:"listItem",
};
const marks:Record<string,string>={strong:"bold",em:"italic",code:"code"};

export class BlockError extends Error {}

export function checkedLatex(text:string,display:boolean) {
  const latex=text.trim().replace(/^\$\$([\s\S]+)\$\$$/,"$1").trim();
  try {
    if(!latex || latex.length>2000 || /\\(?:href|url|html\w*|includegraphics|def|gdef|newcommand)\b/.test(latex)) throw new Error();
    katex.renderToString(latex,{displayMode:display,throwOnError:true,trust:false,maxExpand:500,maxSize:20});
    return latex;
  } catch { throw new BlockError("I couldn’t render an equation. Try a simpler formula. Your document is unchanged."); }
}

const inlineMath=/`[^`\n]*`|(?<![\\$])\$([^$\s](?:[^$\n]*[^$\s])?)\$(?![\d$])/gu;
export function hasInlineMath(text:string) {
  return Array.from(text.matchAll(inlineMath)).some(match=>!!match[1]);
}

export function draftBlocks(doc:Node,text:string,blank:boolean,structured=false) {
  const schema=doc.type.schema;
  const attrs=blank ? doc.firstChild?.attrs : null;
  // Shield LaTeX from Markdown's backslash, emphasis and subscript rules.
  const formulas:string[]=[];
  if(structured) {
    if(/[\uE000\uE001]/.test(text)) throw new BlockError("Unsupported characters in the proposal.");
    text=text.replace(inlineMath,(match,tex)=>{
      if(!tex) return match;
      return "\uE000"+(formulas.push(checkedLatex(tex,false))-1)+"\uE001";
    });
  }
  function convert(input:ParsedNode):Node[] {
    if(input.isText) {
      const styles=input.marks.flatMap(mark=>{
        const name=marks[mark.type.name];
        return name?[schema.mark(name)]:[];
      });
      if(!formulas.length) return [schema.text(input.text!,styles)];
      return input.text!.split(/\uE000(\d+)\uE001/).flatMap((part,i)=>i%2 ?
        [schema.nodes.mathInline.create({latex:formulas[Number(part)]})] : part?[schema.text(part,styles)]:[]);
    }
    const type=nodes[input.type.name];
    if(!type) throw new Error("Unsupported draft block");
    const properties=type==="heading"?{level:Math.min(3,input.attrs.level)}:
      type==="orderedList"?{start:input.attrs.order}:type==="paragraph"?attrs:null;
    return [schema.nodes[type].createChecked(properties,input.content.content.flatMap(convert))];
  }
  try {
    const blocks:Node[]=[];
    parser.parse(text).forEach(input=>{
      const [block]=convert(input);
      if(block.type!==schema.nodes.paragraph) {
        blocks.push(block);
        return;
      }
      // Standalone drafts also use single newlines as paragraph boundaries.
      let line:Node[]=[];
      block.forEach(child=>{
        if(child.type!==schema.nodes.hardBreak) line.push(child);
        else {
          blocks.push(block.copy(Fragment.fromArray(line)));
          line=[];
        }
      });
      blocks.push(block.copy(Fragment.fromArray(line)));
    });
    if((structured && blocks.length) || blocks.some(block=>block.textContent.trim())) return Fragment.fromArray(blocks);
  } catch {
    if(structured) throw new BlockError("I couldn’t format this passage. Try a shorter selection.");
    // Unknown structures stay literal so preview and acceptance remain identical.
  }
  return Fragment.fromArray(text.split("\n").map(line=>
    schema.nodes.paragraph.create(attrs,line?schema.text(line):undefined)));
}
