import { z } from "zod";
import {grid,tableBlock,tableOperation} from "./table";

const text = z.string().min(1).refine(t => !!t.trim());
const format = z.strictObject({
	type: z.literal("format"),
	quote: z.string().trim().min(1).max(500).optional(),
	bold: z.boolean().optional(),
	italic: z.boolean().optional(),
	underline: z.boolean().optional(),
	strike: z.boolean().optional(),
	highlight: z.enum(["Yellow","Mint","Peach","Rose","Lilac","Sky","none"]).optional(),
	ink: z.enum(["Blue","Green","Gold","Red","Violet","Gray","none"]).optional(),
	fontFamily: z.enum(["Sans","Serif","Mono","Hand","Humanist","Book","none"]).optional(),
	fontSize: z.number().int().min(10).max(72).optional(),
	align: z.enum(["left","center","right","justify"]).optional(),
	lineSpacing: z.enum(["1.2","1.4","1.5","1.7","2"]).optional(),
	heading: z.number().int().min(0).max(3).optional(),
});
const block = z.discriminatedUnion("type", [
	format,tableBlock,
	z.strictObject({type: z.literal("markdown"), text}),
	z.strictObject({type: z.literal("math"), text: text.max(2000)}),
	z.strictObject({type: z.literal("diagram"), text: text.max(5000)}),
	z.strictObject({type: z.literal("code"), text, language: z.string().regex(/^[a-zA-Z0-9+#._-]{1,30}$/).optional()}),
	z.strictObject({type: z.literal("checklist"), items: z.array(z.strictObject({
		text: text.max(2000), checked: z.boolean().optional(),
	})).min(1).max(100)}),
	z.strictObject({type: z.literal("divider")}),
]);
export const blockList = z.array(block).min(1).max(80).refine(
	blocks => blocks.filter(b => b.type === "diagram").length <= 3 &&
		(!blocks.some(b=>b.type==="format") || blocks.every(b=>b.type==="format")),
);

export const placement = z.enum(["after","replace","format"]);
export type Placement = z.infer<typeof placement>;

export type Block = z.infer<typeof block>;
const id = z.string().regex(/^b[1-9]\d{0,4}$/);
const edge = z.union([id,z.enum(["start","end","cursor"])]);
const quote = z.string().min(1).max(2000).optional();
const blocks = blockList.refine(bs=>bs.every(b=>b.type!=="format"));
const operation = z.discriminatedUnion("op",[
    tableOperation,
    z.strictObject({op:z.literal("insert"),after:edge,blocks}),
    z.strictObject({op:z.literal("replace"),id,to:id.optional(),quote,blocks:z.union([blocks,z.tuple([])])}),
    z.strictObject({op:z.literal("move"),id,to:id.optional(),after:edge}),
    z.strictObject({op:z.literal("format"),id,to:id.optional(),...format.omit({type:true}).shape}),
    z.strictObject({op:z.literal("edit"),id,quote,text}),
]);
export const operations=z.array(operation).min(1).max(32).refine(ops=>
    ops.flatMap(op=>"blocks" in op ? op.blocks:[]).filter(b=>b.type==="diagram").length<=3);
export type Operation=z.infer<typeof operation>;

// IDs refer to this request's ordered list, never global document offsets.
export const targets=z.array(z.strictObject({
    type:z.string().min(1).max(30),
    content:z.array(z.union([z.string(),z.number().int().nonnegative()])),
    rows:grid.optional(),header:z.boolean().optional(),
    partial:z.boolean().optional(),
    marked:z.array(z.number().int().nonnegative()).optional(),
})).max(5000);

export function validateOps(ops:Operation[],map:z.infer<typeof targets>,cursor:boolean) {
    const exists=(value:string)=>/^b[1-9]\d*$/.test(value) && Number(value.slice(1))<=map.length;
    for(const op of ops) {
        if(cursor && (op.op!=="insert" || op.after!=="cursor")) throw new Error("Cursor insertion only");
        if("id" in op && (!exists(op.id) || ("to" in op && op.to && (!exists(op.to) ||
          Number(op.to.slice(1))<Number(op.id.slice(1)))))) throw new Error("Invalid target");
        if(op.op==="table") {
            const target=map[Number(op.id.slice(1))-1];
            if(target?.type!=="table" || !target.rows || target.partial &&
              op.steps.some(step=>step.action!=="set" && step.action!=="style")) throw new Error("Invalid table target");
        }
        if("after" in op && !(exists(op.after) || ["start","end"].includes(op.after) || (cursor && op.after==="cursor")))
            throw new Error("Invalid anchor");
    }
}

export const proposalInstructions = `For new documents, structure, formatting, math, code, diagrams, placement or mixed changes, return {"kind":"proposal","ops":[...]}.
document is the ONLY authorized scope, in order. b1 etc identify blocks. Numbers inside content point to editable run IDs, strings are fixed text. Preserve marked phrases verbatim unless asked to change them. To change a marked value use edit with quote equal to just the old value and text equal to its replacement. If a target is unclear ask ONE question. A selection is the entire supplied passage. Never repeat the source alongside a transformation.
Return only the required operations against the ORIGINAL document. Combine changes to the same block. Ranges end at inclusive to. Never overlap.
- {"op":"insert","after":"b1","blocks":[...]} for new material. To insert BEFORE a heading, use its preceding block, or "start" if first. Use "end" for a fresh draft or append. For cursor context ONLY insert after "cursor".
- {"op":"replace","id":"b2","blocks":[...]} converts the exact selection, a block or a range (optional "to":"b3"). Use blocks:[] ONLY for explicit deletion. To change an existing diagram, including adding a step, REPLACE just that diagram with one complete diagram. Never duplicate it. Protected drawings without Mermaid source are read-only.
- {"op":"edit","id":"b1","quote":"exact unique words","text":"new words with $x^2$"} for inline math or prose in a mixed operation. Omit quote for the whole supplied text block. Always replace in place for "write this as a formula". For a partial sentence use inline math in markdown, never append.
- {"op":"move","id":"b3","after":"b1"} moves existing blocks. To move a PENDING insertion return that insertion with a changed after.
- {"op":"format","id":"b1","quote":"exact phrase","bold":true} keeps wording. Omit quote for the entire target. Optional keys: bold, italic, underline, strike (booleans), highlight (Yellow Mint Peach Rose Lilac Sky none), ink (Blue Green Gold Red Violet Gray none), fontFamily (Sans Serif Mono Hand Humanist Book none), fontSize (10 12 14 15 16 17 18 19 20 22 24 28 32 36 42 48 56 64 72), align (left center right justify), lineSpacing ("1.2" "1.4" "1.5" "1.7" "2"), heading (integer 1 to 3, 0 for paragraph). Paragraph options apply to whole paragraphs only.
Block formats, in reading order. Return only the requested material. No external assets or executable content. Escape backslashes and newlines for JSON.
{"type":"markdown","text":"# Title\\n\\nProse with **bold**, *italic*, inline $x^2$, lists or > quotes."} Use # through ###, blank lines between paragraphs. Use dollar delimiters only for inline math. Keep currency literal. Never use display math in markdown. Split prose around each display equation: introduction block, math block, then explanation block.
{"type":"math","text":"E=mc^2"} for display equations in KaTeX LaTeX without delimiters.
{"type":"checklist","items":[{"text":"Task","checked":false}]} Keep checked states if supplied.
{"type":"code","language":"python","text":"print(1)"} for literal, non-executing code.
{"type":"divider"} for a section break.
{"type":"diagram","text":"flowchart TD\\nA[Draft] --> B{Approved?}\\nB -->|Yes| C[Publish]\\nB -->|No| A"} for an editable Mermaid drawing. Prefer compact top-down flowcharts with at most 8 nodes unless explicitly asked for more detail. Use top-down for more than four steps unless the writer requests otherwise. Also supported: sequenceDiagram, classDiagram, stateDiagram-v2, erDiagram. No other diagram syntax. Translate concepts to a flowchart if needed. Use short plain labels (at most 2 words on arrows), simple IDs, one edge per line, at most 35 edges. No links, HTML, directives, themes, styles, icons, images or interactions. Quote labels containing parentheses. Max 3 diagrams.`;
