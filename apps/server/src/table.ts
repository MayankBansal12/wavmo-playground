import { z } from "zod";

// The first row is part of the grid. Addresses are one-based within the
// shared rectangle, never offsets into the writer's document.
const index=z.number().int().min(1).max(200);
const value=z.string().max(4000);
const alignment=z.enum(["left","center","right"]);
const row=z.array(value).min(1).max(24);
export const grid=z.array(row).min(1).max(200).refine(rows=>
  rows.length*rows[0]!.length<=1500 && rows.every(r=>r.length===rows[0]!.length));
const appearance={
  header:z.boolean().optional(),striped:z.boolean().optional(),
  borders:z.enum(["all","rows","none"]).optional(),
};
const steps=z.array(z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("set"),row:index,column:index,text:value}),
  z.strictObject({action:z.literal("style"),row:index.optional(),column:index.optional(),
    align:alignment.optional(),bold:z.boolean().optional(),
    highlight:z.enum(["Yellow","Mint","Sky","Rose","none"]).optional()}),
  z.strictObject({action:z.literal("layout"),...appearance}),
  z.strictObject({action:z.literal("addRow"),after:index.or(z.literal(0)).optional(),values:row}),
  z.strictObject({action:z.literal("addColumn"),after:index.or(z.literal(0)).optional(),values:z.array(value).min(1).max(200)}),
  z.strictObject({action:z.literal("deleteRow"),row:index}),
  z.strictObject({action:z.literal("deleteColumn"),column:index}),
  z.strictObject({action:z.literal("sort"),column:index,order:z.enum(["asc","desc"])}),
  z.strictObject({action:z.literal("transpose")}),
  z.strictObject({action:z.literal("summary"),method:z.enum(["sum","average"]),columns:z.array(index).min(1).max(24),label:value.optional()}),
  z.strictObject({action:z.literal("percent"),sourceColumn:index,label:value.optional()}),
  z.strictObject({action:z.literal("highest"),column:index}),
])).min(1).max(80);
export const tableBlock=z.strictObject({type:z.literal("table"),rows:grid,...appearance,
  align:z.array(alignment).max(24).optional(),steps:steps.optional()});
export const tableOperation=z.strictObject({op:z.literal("table"),id:z.string().regex(/^b[1-9]\d{0,4}$/),steps});
export type TableBlock=z.infer<typeof tableBlock>;
export type TableStep=z.infer<typeof steps>[number];

export const tableInstructions=`Use a native table block inside insert or replace, NEVER Markdown pipes for document tables:
{"type":"table","rows":[["Item","Qty"],["Pens","12"]],"header":true,"align":["left","right"]}. All cells are strings. Equal row lengths. First row is the header unless header:false. Optional striped:boolean, borders:"rows"|"all"|"none", steps. Transcribe images faithfully, blank for unreadable cells, never infer missing data.
For existing tables use ONE {"op":"table","id":"b1","steps":[...]} per table. Never regenerate it. Row and column numbers start at 1 within the provided rows, INCLUDING the header as row 1. Execute steps in order:
{"action":"set","row":2,"column":2,"text":"14"} changes exactly one cell.
{"action":"style","row":1,"bold":true} optional row or column or both (omit both for whole grid), bold:boolean, align:left/center/right, highlight:Yellow/Mint/Sky/Rose/none.
For partial tables ONLY set and style. Whole tables also support:
{"action":"layout","header":true,"striped":true,"borders":"rows"} (specify only requested properties)
{"action":"addRow","values":["Book","3"]} or addColumn with one string per row. Optional after index (0 prepends, default appends). deleteRow with row, deleteColumn with column. Only delete explicitly requested data.
{"action":"sort","column":2,"order":"desc"} or asc. {"action":"transpose"}.
ALWAYS delegate calculations to the editor using {"action":"summary","method":"sum","columns":[2,3],"label":"Total"} (or average), {"action":"highest","column":3} highlights the maximum. For a new share or percentage column, {"action":"percent","sourceColumn":2,"label":"Share"} alone reads existing column 2 and automatically appends a new column of shares of its total. NEVER addColumn for this. For example sort Qty and show shares: [{"action":"sort","column":2,"order":"desc"},{"action":"percent","sourceColumn":2,"label":"Share"}]. Run summary last. Never write calculated numbers yourself.`;
