import {expect,test,type Page} from "@playwright/test";
import type {Editor} from "@tiptap/react";
import {attach} from "./attach";

const btn=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const editor=(p:Page)=>p.locator(".prose");
const table=(p:Page)=>editor(p).locator("table");
const message=(p:Page)=>p.getByLabel("Message",{exact:true});
const answer={kind:"answer",text:"Yes."};
const proposal=(...ops:unknown[])=>({kind:"proposal",ops});
const change=(...steps:unknown[])=>proposal({op:"table",id:"b1",steps});
const set=(row:number,column:number,text:string)=>({action:"set",row,column,text});
const sheet="Product\tCount\tPrice\nPens\t12\t$1.10\nBook\t4\t$2.20";
const create=proposal({op:"insert",after:"end",blocks:[{type:"table",rows:sheet.split("\n").map(s=>s.split("\t"))}]});
async function setup(p:Page,replies:unknown[]=[]) {
  const calls:Record<string,any>[]=[];
  await p.route("**/api/chat",r=>{
    calls.push(r.request().postDataJSON());
    return r.fulfill({json:replies.shift()??answer});
  });
  await p.goto("/playground?start=blank");
  await expect(editor(p)).toBeFocused({timeout:20000});
  return calls;
}
async function paste(p:Page,text=sheet,type="text/plain") {
  await editor(p).evaluate((el,{text,type})=>{
    const transfer=new DataTransfer();
    transfer.setData(type,text);
    el.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:transfer}));
  },{text,type});
}
async function ask(p:Page,text="Update table") {
  await message(p).fill(text);await message(p).press("Enter");
}
async function open(p:Page) {
  await btn(p,"AI assistant").click();
  await attach(p,"Attach document");
}
async function json(p:Page) {
  return editor(p).evaluate(el=>(el as HTMLElement & {editor:Editor}).editor.getJSON());
}
test("slash table, keyboard navigation, adding rows and columns",async({page:p})=>{
  await setup(p);
  await p.keyboard.type("/table");
  await p.keyboard.press("Enter");
  await expect(table(p).locator("th")).toHaveCount(3);
  await p.keyboard.type("Item");
  await p.keyboard.press("Tab");await p.keyboard.type("Cost");
  await expect(table(p).locator("th").nth(1)).toHaveText("Cost");
  await btn(p,"Add row below").click();
  await expect(table(p).locator("tr")).toHaveCount(4);
  await btn(p,"Add column right").click();
  await expect(table(p).locator("tr").first().locator("th")).toHaveCount(4);
});
test("pasted CSV handles quoting, preserves literal formulas and saves native cells",async({page:p})=>{
  await setup(p);
  await paste(p,'Name,Value\r\n"Ray, J.",123\r\n"Tim ""T""",=A1+1');
  await expect(table(p).locator("td")).toHaveText(["Ray, J.","123",'Tim "T"',"=A1+1"]);
  await p.waitForTimeout(800);
  await p.reload();
  await expect(table(p).locator("td").last()).toHaveText("=A1+1");
});
test("plain prose and ragged data stay prose",async({page:p})=>{
  await setup(p);await paste(p,"Hello, world.\nGoodbye, friends.");await paste(p,"X\tY\nZ");
  await expect(table(p)).toHaveCount(0);
});
test("create, preview, format, calculate and restore the original table in one undo",async({page:p})=>{
  const calls=await setup(p,[create,change(set(3,2,"6"),{action:"style",column:2,align:"right"},
    {action:"layout",striped:true,borders:"rows"},{action:"highest",column:2},{action:"summary",method:"sum",columns:[2,3]})]);
  await btn(p,"AI assistant").click();await ask(p,"New table");
  await expect(p.locator(".ai-draft table")).toHaveCount(1);
  expect((await json(p)).content?.[0].type).toBe("paragraph");
  await btn(p,"Accept").click();
  const before=await json(p);
  await ask(p);
  await expect(p.locator(".ai-draft td del")).toHaveText("4");
  await expect(p.locator(".ai-draft tr").last().locator("td")).toHaveText(["Total","18","$3.30"]);
  expect(calls[1].targets[0].rows[1]).toEqual(["Pens","12","$1.10"]);
  await btn(p,"Show original").click();
  await expect(table(p)).toHaveCount(1);
  await btn(p,"Show suggestion").click();
  await btn(p,"Accept").click();
  await expect(table(p)).toHaveAttribute("data-striped","true");
  await expect(table(p).locator("[data-shade=Mint]")).toHaveText("12");
  await expect(table(p).locator("td").nth(1)).toHaveCSS("text-align","right");
  await p.keyboard.press("Control+z");
  await expect.poll(()=>json(p)).toEqual(before);
  await p.keyboard.press("Control+Shift+z");
  await expect(table(p).locator("tr")).toHaveCount(4);
});

test("a selected column excludes intervening cells even after accepting a local change",async({page:p})=>{
  const calls=await setup(p,[change(set(2,1,"8")),answer]);
  await paste(p);
  await editor(p).evaluate(el=>{
    const ed=(el as HTMLElement & {editor:Editor}).editor;
    const pos:number[]=[];
    ed.state.doc.descendants((node,i)=>{if(node.type.name==="tableCell") pos.push(i);});
    ed.commands.setCellSelection({anchorCell:pos[1],headCell:pos[4]});
  });
  await btn(p,"Ask about selected cells").click();
  await expect(p.locator(".attached-paper")).toContainText("Cells B2–B3");
  await ask(p);
  await expect(btn(p,"Accept")).toBeVisible();
  expect(calls[0].targets[0].rows).toEqual([["12"],["4"]]);
  expect(JSON.stringify(calls[0])).not.toMatch(/Book|Pens|Price|1[.]10/);
  await btn(p,"Accept").click();
  await expect(table(p).locator("td").nth(4)).toHaveText("8");
  await ask(p,"what changed?");
  await expect(p.locator(".assistant-prose")).toBeVisible();
  expect(calls[1].targets[0].rows).toEqual([["12"],["8"]]);
  expect(JSON.stringify(calls[1])).not.toMatch(/Book|Pens|Price|1[.]10/);
});

test("sort moves entire rich rows, decimal shares and averages are computed locally",async({page:p})=>{
  await setup(p,[change({action:"sort",column:2,order:"asc"},{action:"percent",sourceColumn:2},{action:"summary",method:"average",columns:[2,3]})]);
  await paste(p,'<table><tr><th>Name</th><th>N</th><th>Price</th></tr><tr><td><strong>A</strong></td><td>12</td><td>0.10</td></tr><tr><td><a href="https://example.org">B</a></td><td>4</td><td>0.20</td></tr></table>',"text/html");
  await open(p);await ask(p);
  await btn(p,"Accept").click();
  const rows=table(p).locator("tr");
  await expect(rows.nth(1).locator("a")).toHaveAttribute("href","https://example.org");
  await expect(rows.nth(2).locator("strong")).toHaveText("A");
  await expect(rows.nth(1).locator("td").last()).toHaveText("25%");
  await expect(rows.last().locator("td")).toHaveText(["Average","8","0.15",""]);
});
test("invalid requests leave every cell intact",async({page:p})=>{
  await setup(p,[change(set(99,2,"9")),change({action:"summary",method:"sum",columns:[1]})]);
  await paste(p);const before=await json(p);
  await open(p);await ask(p);
  await expect(p.locator(".desk-chat [role=alert]")).toContainText("match those cells");
  await ask(p,"sum");
  await expect(p.locator(".desk-chat [role=alert]")).toContainText("matching units");
  expect(await json(p)).toEqual(before);
});
test("click, apply, undo and reject independent cell changes without resurrecting them",async({page:p})=>{
  const calls=await setup(p,[change(set(2,2,"8"),set(3,1,"Books"),set(3,2,"14")),answer]);
  await paste(p);await open(p);await ask(p);
  await p.locator(".ai-cell").filter({hasText:"Books"}).click();
  await expect(p.locator(".ai-cell.ai-current")).toContainText("Books");
  await btn(p,"Apply change").click();
  await expect.poll(async()=>JSON.stringify(await json(p))).toContain("Books");
  await btn(p,"Undo decision").click();
  await expect(p.locator(".ai-cell")).toHaveCount(3);
  await btn(p,"Reject change").click();
  await expect(p.locator(".ai-cell")).toHaveCount(2);
  await ask(p,"What would that change?");
  await expect(p.locator(".assistant-prose")).toBeVisible();
  expect(calls[1].refining.ops[0].steps).toEqual([set(2,2,"8"),set(3,2,"14")]);
  await btn(p,"Apply change").click();
  await btn(p,"Accept").click();
  await expect(table(p).locator("td")).toHaveText(["Pens","8","$1.10","Book","14","$2.20"]);
  await expect(p.locator(".reply").first()).toContainText("Partially accepted");
  await btn(p,"Review again").click();
  await expect(p.locator(".ai-cell")).toHaveCount(1);
  await expect(p.locator(".ai-cell")).toContainText("Books");
  await btn(p,"Accept").click();
  await expect(table(p).locator("td").nth(3)).toHaveText("Books");
});
test("a chat table becomes editable through Add to document, with no extra request",async({page:p})=>{
  const calls=await setup(p,[{kind:"answer",text:"Plan\n\n|Task|Hours|\n|---|---:|\n|**Design**|2|\n|QA|1|"}]);
  await btn(p,"AI assistant").click();await ask(p,"Show the plan in chat");
  await expect(p.locator(".assistant-prose table")).toHaveCount(1);
  await btn(p,"Add to document").click();await btn(p,"Accept").click();
  await expect(table(p).locator("strong")).toHaveText("Design");
  await expect(table(p).locator("td").nth(1)).toHaveCSS("text-align","right");
  expect(calls).toHaveLength(1);
});
test("restructure a grid and discard a transposition without losing the source",async({page:p})=>{
  await setup(p,[change({action:"addRow",values:["Card","2","$0.30"]},{action:"deleteColumn",column:3},
    {action:"addColumn",values:["Code","P","B","C"]},{action:"deleteRow",row:2}),change({action:"transpose"})]);
  await paste(p);await open(p);await ask(p);
  await btn(p,"Accept").click();
  await expect(table(p).locator("td")).toHaveText(["Book","4","B","Card","2","C"]);
  const before=await json(p);
  await ask(p,"Transpose");
  await expect(p.locator(".ai-draft tr").first().locator("td p")).toHaveText(["Book","Card"]);
  await btn(p,"Discard").click();
  expect(await json(p)).toEqual(before);
});
test("sorting and calculating exclude prior summary rows",async({page:p})=>{
  await setup(p,[change({action:"summary",method:"sum",columns:[2]}),change(
    {action:"sort",column:2,order:"desc"},{action:"summary",method:"average",columns:[2]})]);
  await paste(p);await open(p);await ask(p);
  await btn(p,"Accept").click();await ask(p,"Also calculate the average");
  await btn(p,"Accept").click();
  await expect(table(p).locator("tr td:nth-child(2)")).toHaveText(["12","4","16","8"]);
});
test("phone review scrolls a wide table horizontally within the page",async({page:p})=>{
  await p.setViewportSize({width:390,height:844});
  const wide=Array.from({length:2},(_,r)=>Array.from({length:8},(_,c)=>r?String(c):"Task "+c));
  await setup(p,[proposal({op:"insert",after:"end",blocks:[{type:"table",rows:wide}]})]);
  await btn(p,"AI assistant").click();await ask(p);
  const wrap=p.locator(".ai-draft .tableWrapper");
  await expect(wrap).toBeVisible();
  expect(await wrap.evaluate(el=>el.scrollWidth>el.clientWidth && el.clientWidth<=390)).toBe(true);
  await btn(p,"Accept").click();
  await expect(table(p).locator("td").last()).toHaveText("7");
  expect(await p.evaluate(()=>document.body.scrollWidth)).toBeLessThanOrEqual(390);
});
test("a merged cell doesn't block proofreading the rest of the document",async({page:p})=>{
  const calls=await setup(p,[{kind:"proofread",changes:[{id:0,text:"The result"}]}]);
  await paste(p,"<p>Teh result</p><table><tr><th colspan='2'>Summary</th></tr><tr><td>A</td><td>B</td></tr></table>","text/html");
  await open(p);await ask(p,"Proofread");
  await btn(p,"Accept").click();
  expect(calls[0].targets[1].type).toBe("protectedTable");
  await expect(table(p).locator("th")).toHaveAttribute("colspan","2");
  await expect(editor(p)).toContainText("The result");
});
test("Ask about table sends only this table, and the quick action leaves its contents intact",async({page:p})=>{
  const calls=await setup(p,[change({action:"layout",striped:true,borders:"rows"})]);
  await p.keyboard.type("Outside");await p.keyboard.press("Enter");await paste(p);
  await table(p).locator("td").first().click();
  await btn(p,"Ask about table").click();
  await btn(p,"Format this table").click();
  await btn(p,"Accept").click();
  await expect(table(p)).toHaveAttribute("data-borders","rows");
  await expect(table(p).locator("td").first()).toHaveText("Pens");
  expect(calls[0].targets).toHaveLength(1);
  expect(JSON.stringify(calls[0])).not.toContain("Outside");
});
test("turn a selection into a table without sharing adjacent prose and keep that scope for calculations",async({page:p})=>{
  const calls=await setup(p,[proposal({op:"replace",id:"b1",blocks:[{type:"table",rows:[["Item","Units"],["Tea","4"],["Cake","12"]]}]}),
    change({action:"sort",column:2,order:"desc"},{action:"percent",sourceColumn:2})]);
  await p.keyboard.type("Private.");await p.keyboard.press("Enter");
  await p.keyboard.type("Tea 4, Cake 12");await p.keyboard.press("Shift+Home");
  await btn(p,"Ask about selection").click();await btn(p,"Turn into a table").click();
  await btn(p,"Accept").click();
  await ask(p,"Sort it and show shares");
  await btn(p,"Accept").click();
  await expect(table(p).locator("td")).toHaveText(["Cake","12","75%","Tea","4","25%"]);
  await expect(editor(p)).toContainText("Private.");
  expect(JSON.stringify(calls)).not.toContain("Private.");
});
test("the table controls stay outside the grid and can attach a single cell",async({page:p})=>{
  const calls=await setup(p);
  await paste(p);
  await table(p).locator("td").nth(1).click();
  const tools=p.locator(".table-tools");
  await expect(tools).toBeVisible();
  const box=(await table(p).boundingBox())!;
  await expect.poll(async()=>{
    const t=(await tools.boundingBox())!;
    return t.y>=box.y+box.height || t.y+t.height<=box.y;
  }).toBe(true);
  const options=btn(p,"Table options");
  await options.focus();
  await p.keyboard.press("d");
  await expect(table(p).locator("td")).toHaveCount(6);
  await options.click();
  await p.keyboard.press("d");
  await expect(table(p).locator("td")).toHaveCount(6);
  await p.getByRole("menuitem",{name:"Delete column"}).click();
  await expect(table(p).locator("td")).toHaveCount(4);
  await p.keyboard.press("Control+z");
  await expect(table(p).locator("td")).toHaveCount(6);
  // A second fast click at the same coordinates selects the word and
  // opens the text toolbar. Place the caret at a distinct point in B2.
  await table(p).locator("td").nth(1).click({position:{x:14,y:12}});
  await options.click();
  await p.getByRole("menuitem",{name:"Ask about this cell"}).click();
  await expect(p.locator(".attached-paper")).toContainText("Cell B2");
  await ask(p,"What value?");
  await expect(p.locator(".assistant-prose")).toBeVisible();
  expect(calls[0].targets[0].rows).toEqual([["12"]]);
  expect(JSON.stringify(calls)).not.toMatch(/Book|Pens|Price/);
});

test("HTML download preserves native cells, alignment, highlights and escaped values",async({page:p})=>{
  await setup(p,[change({action:"layout",borders:"rows",striped:true},
    {action:"style",column:2,align:"right"},{action:"highest",column:2})]);
  await paste(p,"Product\tCount\n<rare>\t12\nB\t2");
  await open(p);await ask(p);
  await btn(p,"Accept").click();
  await p.getByRole("button",{name:"Wavmo"}).click();
  const download=p.waitForEvent("download");
  await p.getByRole("menuitem",{name:"Download HTML"}).click();
  const {readFile}=await import("node:fs/promises");
  const html=await readFile(await (await download).path(),"utf8");
  expect(html).toContain('<table data-borders="rows" data-striped="true">');
  expect(html).toContain("&lt;rare&gt;");
  expect(html).toContain('<td style="background:light-dark(#bcebd5,#265142);text-align:right">');
});
