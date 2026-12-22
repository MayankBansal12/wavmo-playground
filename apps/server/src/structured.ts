import { z } from "zod";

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
	format,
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

// Pick the destination outside the model. A request for a diagram normally
// adds one below the source. Only explicit transformations replace prose.
export function structuredIntent(command:string,blockKind?:string): Placement | undefined {
	if (blockKind && /^(?:make|redo|simplify|update|edit|fix|modify|improve|change|revise|adjust|remove|shorten|rename|replace|expand|rearrange)\b/i.test(command)) return "replace";
	const transform = /^(?:turn|convert|transform|regroup|reformat|format|reorganize|restructure|organize|replace|change|split|structure)\b/i.test(command) ||
		/\b(?:into|in place of|instead of|as a[n]?)\b/i.test(command);
	const rich = /\b(?:diagrams?|flow[ -]?charts?|mermaid|visuali[sz](?:e|ation)|draw|mind[ -]?map|equations?|formulas?|maths?|latex|katex|check[ -]?lists?|to-do list|task list|code(?: blocks?| samples?| snippets?)?|bullet(?:ed)?(?: points?| lists?)?|numbered lists?|ordered lists?|block ?quotes?|dividers?|horizontal rules?|headings?|subheadings?|markdown)\b/i.test(command);
	const style = /\b(?:bold(?:face)?|italic(?:s|ize|ise)?|underline|strikethrough|strike through|highlight|font|color|colour|align|center|centre|spacing|heading|h[123]|centered|centred|serif|sans|monospace|italici[sz]e)\b/i.test(command);
	if (style && !/^(?:write|draft|create|generate|compose|draw|add (?:a|an|new))\b/i.test(command) &&
		!(/\b(?:checklist|diagram|flowchart|equation|bullets?|lists?|headings|subheadings|restructure|rewrite)\b/i.test(command)))
		return "format";
	if (!rich && !/^(?:reformat|restructure|structure|format)\b/i.test(command)) return;
	if (/^(?:replace|turn|convert|transform|reformat|restructure|structure|format)\b/i.test(command)) return "replace";
	if (/^(?:add|insert|include|append|write|draft|create|generate|compose|draw|visuali[sz]e)\b/i.test(command)) return "after";
	return transform || /^(?:make (?:it|this|these)|rewrite|use|apply|rework|simplify|update|edit|fix)\b/i.test(command) ? "replace" : "after";
}

export function structuredInstructions(mode:Placement) {
	const start = 'Respond with {"kind":"blocks","explanation":"up to 18 words for the writer","blocks":[...]}. Return the entire proposed result, including unchanged parts of a pending proposal. For a question or missing source, use {"kind":"answer","text":"..."} instead.';
	if (mode === "format") return start + `
Style the attached writing without rewriting words. Only use format objects like {"type":"format","bold":true,"highlight":"Yellow"}. By default apply to the entire supplied passage. To target a specific phrase, include quote, a unique exact substring on one line. Omit all unrequested keys.
Optional keys: bold, italic, underline, strike (booleans), highlight (Yellow Mint Peach Rose Lilac Sky none), ink (Blue Green Gold Red Violet Gray none), fontFamily (Sans Serif Mono Hand Humanist Book none), fontSize (10 12 14 15 16 17 18 19 20 22 24 28 32 36 42 48 56 64 72), align (left center right justify), lineSpacing ("1.2" "1.4" "1.5" "1.7" "2"), heading (integer 1 to 3, 0 for paragraph). Paragraph options apply to whole paragraphs only.`;
	return start + (mode==="replace" ?
		" Replace the attached passage with the complete transformation. Preserve all facts and all unrelated text. Each phrase in keep has formatting. Retain it exactly once, verbatim, in the new prose." :
		" The editor inserts the new blocks below the source. Never repeat the source or claim to replace it.") + `
When replacing a single blockKind, return one block of that exact type. Use only these block types. Combine them as needed in reading order. No HTML, URLs, images, extra keys or wrapping fences. For a single diagram, equation, code sample or checklist return just that block. Escape all backslashes and newlines in JSON.
{"type":"markdown","text":"# Title\\n\\nProse with **bold**, *italic*, inline $x^2$, lists or > quotes."} Use # through ###, blank lines between paragraphs. Use dollar delimiters only for inline math. Keep currency literal. Never use display math in markdown. Split prose around each display equation: introduction block, math block, then explanation block.
{"type":"math","text":"E=mc^2"} for display equations in KaTeX LaTeX without delimiters.
{"type":"checklist","items":[{"text":"Task","checked":false}]} Keep checked states if supplied.
{"type":"code","language":"python","text":"print(1)"} for literal, non-executing code.
{"type":"divider"} for a section break.
{"type":"diagram","text":"flowchart TD\\nA[Draft] --> B{Approved?}\\nB -->|Yes| C[Publish]\\nB -->|No| A"} for an editable Mermaid drawing. Prefer compact top-down flowcharts. Also supported: sequenceDiagram, classDiagram, stateDiagram-v2, erDiagram. No other diagram syntax. Translate concepts to a flowchart if needed. Use short plain labels, simple IDs, one edge per line, at most 35 edges. No links, HTML, directives, themes, styles, icons, images or interactions. Quote labels containing parentheses. Max 3 diagrams.`;
}

export type Block = z.infer<typeof block>;
