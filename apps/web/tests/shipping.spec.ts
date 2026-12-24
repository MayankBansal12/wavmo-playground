import {expect,test,type Page} from "@playwright/test";
import type {Editor} from "@tiptap/react";
import {attach} from "./attach";

const btn=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const prose=(p:Page)=>p.locator(".prose");
const message=(p:Page)=>p.getByLabel("Message",{exact:true});
const grid="<table><tr><th>Item</th><th>Price</th></tr><tr><td>Ink</td><td>$8</td></tr><tr><td>Paper</td><td>$15</td></tr></table>";
const total={op:"table",id:"b2",steps:[{action:"summary",method:"sum",columns:[2]}]};
const proof={kind:"proofread",changes:[{id:1,text:"The result."}]};

async function setup(p:Page,html:string,reply:unknown={kind:"answer",text:"OK"}) {
  const calls:Record<string,unknown>[]=[];
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;});
  await p.route("**/api/chat",async r=>{
    calls.push(r.request().postDataJSON());
    await wait;
    await r.fulfill({json:reply});
  });
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused({timeout:20000});
  if(html) await prose(p).evaluate((el,html)=>(el as HTMLElement & {editor:Editor}).editor.commands.setContent(html),html);
  return {release,calls};
}
async function ask(p:Page) {
  await message(p).fill("Please check the budget");
  await message(p).press("Enter");
}
async function start(p:Page) {
  await btn(p,"AI assistant").click();
  await attach(p,"Attach document");
  const sent=p.waitForRequest("**/api/chat");
  await ask(p);
  await sent;
}
for(const tag of ["strong","em","a"]) test("mixed update keeps "+tag+" on the new amount and undoes together",async({page:p})=>{
  const html='<p>Budget is <'+tag+(tag==="a"?' href="https://example.org"':'')+'>$42</'+tag+'> for supplies.</p>';
  const edit=tag==="em"?{text:"Budget is $23 for supplies."}:{quote:"$42",text:"$23"};
  const {release}=await setup(p,html+grid,{kind:"proposal",ops:[{op:"edit",id:"b1",...edit},total]});
  release();
  await start(p);
  await btn(p,"Accept").click();
  const amount=prose(p).locator(":scope > p").first().locator(tag);
  await expect(amount).toHaveText("$23");
  if(tag==="a") await expect(amount).toHaveAttribute("href","https://example.org");
  await expect(prose(p).locator("tr").last()).toContainText("$23");
  await p.keyboard.press("Control+z");
  await expect(amount).toHaveText("$42");
  await expect(prose(p).locator("tr")).toHaveCount(3);
});

for(const table of [false,true]) test("typing above an unchanged "+(table?"table":"paragraph")+" keeps the proposal usable",async({page:p})=>{
  const {release}=await setup(p,"<p>Intro.</p>"+(table?grid:"<p>Teh result.</p>"),table?{kind:"proposal",ops:[total]}:proof);
  await start(p);
  await prose(p).locator("p").first().click();
  await p.keyboard.press("End");
  await p.keyboard.press("Enter");
  await p.keyboard.type("New ");
  release();
  const rest="text. I am still writing when the assistant finishes.";
  await p.keyboard.type(rest,{delay:20});
  await expect(prose(p)).toBeFocused();
  await expect(prose(p)).toContainText("New "+rest);
  await expect(btn(p,"Accept")).toHaveCount(0);
  await btn(p,"Review in editor").click();
  await btn(p,"Accept").click();
  await expect(prose(p)).toContainText("New "+rest);
  await expect(prose(p)).toContainText(table?"$23":"The result.");
  await p.keyboard.press("Control+z");
  await expect(prose(p)).toContainText("New text.");
  await expect(prose(p)).not.toContainText(table?"$23":"The result.");
});

test("changing the target blocks replacement and Try again reads the new draft",async({page:p})=>{
  const {release,calls}=await setup(p,"<p>Intro.</p><p>Teh result.</p>",proof);
  await start(p);
  await prose(p).locator("p").last().click();
  await p.keyboard.press("End");
  await p.keyboard.type(" Updated.");
  release();
  await expect(p.locator(".suggestion-label")).toHaveText("Draft changed");
  await expect(btn(p,"Accept")).toHaveCount(0);
  await btn(p,"Try again").click();
  await expect.poll(()=>calls.length).toBe(2);
  expect(calls[1].editable).toEqual(["Intro.","Teh result. Updated."]);
});

for(const share of [true,false]) test("reference comparison asks first and remembers "+(share?"consent":"decline"),async({page:p})=>{
  const {release,calls}=await setup(p,"");
  release();
  await p.keyboard.type("Reference notes");
  await btn(p,"Create document").click();
  await expect(prose(p)).toHaveText("");
  await expect(prose(p)).toBeFocused({timeout:20000});
  await p.keyboard.type("Proposal");
  await expect(prose(p)).toHaveText("Proposal");
  await btn(p,"AI assistant").click();
  await attach(p,"Reference another document");
  await btn(p,"Reference notes").click();
  await ask(p);
  await expect(btn(p,"Send with document")).toBeVisible();
  expect(calls).toHaveLength(0);
  await btn(p,share?"Send with document":"Send without text").click();
  await expect(p.locator(".assistant-prose")).toHaveCount(1);
  await ask(p);
  await expect(p.locator(".assistant-prose")).toHaveCount(2);
  for(const call of calls) {
    expect(call.reference).toBe("Reference notes");
    expect(call.editable).toEqual(share?["Proposal"]:[]);
  }
});

test("detaching a single cell offers a fresh document choice",async({page:p})=>{
  const {calls}=await setup(p,"<p>Proposal</p>"+grid);
  await prose(p).locator("td").first().click();
  await btn(p,"Table options").click();
  await p.getByRole("menuitem",{name:"Ask about this cell"}).click();
  await btn(p,"Remove context").click();
  await ask(p);
  await expect(btn(p,"Send with document")).toBeVisible();
  expect(calls).toHaveLength(0);
});

test("print includes only committed writing even with a pending suggestion and private chat",async({page:p})=>{
  const {release}=await setup(p,"<p>Intro.</p><p>Teh result.</p>"+grid,proof);
  release();
  await start(p);
  await expect(btn(p,"Accept")).toBeVisible();
  await message(p).fill("Private message");
  await p.emulateMedia({media:"print"});
  await p.evaluate(()=>window.dispatchEvent(new Event("beforeprint")));
  await expect(p.locator(".desk")).toBeHidden();
  const output=p.locator(".writing-print");
  await expect(output).toBeVisible();
  await expect(output).toContainText("Teh result.");
  await expect(output).not.toContainText(/The result|Private message|AI assistant/);
  await expect(output.locator("tr")).toHaveCount(3);
  await p.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
  await p.emulateMedia({media:"screen"});
  await expect(output).toHaveCount(0);
  await expect(message(p)).toHaveValue("Private message");
  await expect(btn(p,"Accept")).toBeVisible();
});

test("plain Markdown paste on an empty line creates a heading, list and native table",async({page:p})=>{
  await setup(p,"");
  await prose(p).evaluate(el=>{
    const transfer=new DataTransfer();
    transfer.setData("text/plain","# Proposal\n\n- **First**\n- Second\n\n| Cost | USD |\n|---|---|\n| Pen | 3 |");
    el.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:transfer}));
  });
  await expect(prose(p).locator("h1")).toHaveText("Proposal");
  await expect(prose(p).locator("li strong")).toHaveText("First");
  await expect(prose(p).locator("td")).toHaveText(["Pen","3"]);
});

test("an edit to a table cell blocks an outdated total and offers a fresh request",async({page:p})=>{
  const {release,calls}=await setup(p,"<p>Budget</p>"+grid,{kind:"proposal",ops:[total]});
  await start(p);
  await prose(p).locator("td").last().click();
  await p.keyboard.press("End");
  await p.keyboard.type("0");
  release();
  await expect(p.locator(".suggestion-label")).toHaveText("Draft changed");
  await expect(btn(p,"Accept")).toHaveCount(0);
  await expect(prose(p).locator("td").last()).toHaveText("$150");
  await btn(p,"Try again").click();
  await expect.poll(()=>calls.length).toBe(2);
  expect(JSON.stringify(calls[1].targets)).toContain("$150");
  await btn(p,"Accept").click();
  await expect(prose(p).locator("td").last()).toHaveText("$158");
});

test("a shifted selection stays private and distinct from identical text elsewhere",async({page:p})=>{
  const {release,calls}=await setup(p,"<p>Private.</p><p>Teh result.</p><p>Teh result.</p>",
    {kind:"proofread",changes:[{id:0,text:"The result."}]});
  await prose(p).locator("p").last().click();
  await p.keyboard.press("End");
  await p.keyboard.press("Shift+Home");
  await btn(p,"Ask about selection").click();
  const sent=p.waitForRequest("**/api/chat");
  await ask(p);
  await sent;
  await prose(p).locator("p").first().click();
  await p.keyboard.press("End");
  await p.keyboard.type(" Confidential.");
  release();
  await btn(p,"Review in editor").click();
  await btn(p,"Accept").click();
  await expect(prose(p).locator("p")).toHaveText(["Private. Confidential.","Teh result.","The result."]);
  await ask(p);
  await expect.poll(()=>calls.length).toBe(2);
  expect(calls[1].editable).toEqual(["The result."]);
  expect(JSON.stringify(calls)).not.toMatch(/Private|Confidential/);
});

test("a reply between focus and the first key waits, then invalidates if the target changes",async({page:p})=>{
  const {release}=await setup(p,"<p>Intro.</p><p>Teh result.</p>",proof);
  await start(p);
  await prose(p).locator("p").last().click();
  await p.keyboard.press("End");
  release();
  await expect(btn(p,"Review in editor")).toBeVisible();
  await expect(prose(p)).toBeFocused();
  await p.keyboard.type(" My change.");
  await expect(btn(p,"Try again")).toBeVisible();
  await expect(btn(p,"Review in editor")).toHaveCount(0);
  await expect(prose(p)).toContainText("Teh result. My change.");
});

test("a deferred review reopens after autosave without losing subsequent writing",async({page:p})=>{
  const {release}=await setup(p,"<p>Intro.</p><p>Teh result.</p>",proof);
  await start(p);
  await prose(p).locator("p").first().click();
  await p.keyboard.press("End");
  await p.keyboard.type(" Before.");
  release();
  await expect(btn(p,"Review in editor")).toBeVisible();
  await p.keyboard.type(" After.");
  await p.waitForTimeout(1000);
  await p.reload();
  await expect(prose(p)).toContainText("Intro. Before. After.",{timeout:20000});
  if(!await message(p).isVisible()) await btn(p,"AI assistant").click();
  await btn(p,"Review in editor").click();
  await btn(p,"Accept").click();
  await expect(prose(p).locator("p")).toHaveText(["Intro. Before. After.","The result."]);
});
