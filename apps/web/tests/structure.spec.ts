import {attach as attachToChat} from "./attach";
import {expect,test,type Page} from "@playwright/test";

const btn=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const editor=(p:Page)=>p.locator(".prose");
const message=(p:Page)=>p.getByLabel("Message",{exact:true});
const proposal=(placement:string,...blocks:Record<string,unknown>[])=>({kind:"proposal",
  ops:placement==="format"?blocks.map(({type,...style})=>({op:"format",id:"b1",...style})):
  [placement==="replace"?{op:"replace",id:"b1",blocks}:{op:"insert",after:"end",blocks}]});
const drawing={type:"diagram",text:"flowchart TD\nA[Draft] --> B{Ready?}\nB -->|Yes| C[Publish]\nB -->|No| A"};
const tasks={type:"checklist",items:[{text:"**Draft**",checked:true},{text:"Publish"}]};
async function setup(p:Page,replies:unknown[],text="") {
  const calls:Record<string,any>[]=[];
  await p.route("**/api/chat",r=>{
    calls.push(r.request().postDataJSON());
    return r.fulfill({json:replies.shift()});
  });
  await p.goto("/playground?start=blank");
  await expect(editor(p)).toBeFocused({timeout:20000});
  if(text) await p.keyboard.type(text);
  return calls;
}
async function send(p:Page,prompt:string) {
  await message(p).fill(prompt);
  await message(p).press("Enter");
}
async function saved(p:Page) {
  return p.evaluate(async()=>{
    const open=indexedDB.open("wavmo-editor");
    const db=await new Promise<IDBDatabase>(resolve=>open.onsuccess=()=>resolve(open.result));
    const req=db.transaction("kv").objectStore("kv").get("doc");
    return new Promise<any>(resolve=>req.onsuccess=()=>resolve(req.result));
  });
}

test("native mixed draft previews math, tasks, code, drawing then saves and undoes together",async({page:p})=>{
  const calls=await setup(p,[proposal("after",
    {type:"markdown",text:"# Lesson\n\nPay $5 and $10. Let $x_1 + x_2$ be the total.\n\n$$y=1$$"},
    {type:"math",text:"\\frac{1}{2}"},tasks,{type:"divider"},
    {type:"code",language:"python",text:"print(1)"},drawing)]);
  await btn(p,"AI assistant").click();
  await send(p,"Write a lesson with an equation and diagram");
  const preview=p.locator(".ai-draft");
  await expect(preview.locator("img")).toBeVisible({timeout:35000});
  expect(calls[0].targets).toEqual([]);
  await expect(preview.locator("h1")).toHaveText("Lesson");
  await expect(preview.locator(".katex")).toHaveCount(3);
  await expect(preview.locator("input").first()).toBeDisabled();
  await expect(preview.locator("pre")).toHaveText("print(1)");
  await expect(preview.locator("hr")).toBeVisible();
  await btn(p,"Accept").click();
  await expect(editor(p).locator(".drawing-node img")).toBeVisible();
  await expect(editor(p).locator(".math-inline")).toHaveCount(1);
  await expect(editor(p).locator(".math-block .katex")).toHaveCount(2);
  await expect(editor(p).locator(".code-node select")).toHaveValue("python");
  await expect(editor(p).locator("input[type=checkbox]").first()).toBeChecked();
  await expect.poll(async()=>JSON.stringify(await saved(p))).toContain("mermaid");
  const scene=(await saved(p)).content.find((n:any)=>n.type==="drawing").attrs.scene;
  expect(scene.elements.map((e:any)=>e.type)).toEqual(expect.arrayContaining(["text","arrow","diamond"]));
  await p.keyboard.press("Control+z");
  await expect(editor(p)).toHaveText("");
  await p.keyboard.press("Control+Shift+z");
  await expect(editor(p).locator(".drawing-node img")).toBeVisible();
  await p.reload();
  await expect(editor(p).locator(".drawing-node img")).toBeVisible();
  await editor(p).locator(".drawing-node img").click();
  await expect(p.locator(".drawing-editor .excalidraw")).toBeVisible({timeout:15000});
});

test("passage diagram goes after the right paragraph and replay, refinement and acceptance stay scoped",async({page:p})=>{
  const calls=await setup(p,[proposal("after",drawing),proposal("after",drawing),{kind:"answer",text:"OK"}],"Private opening");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Draft then publish");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Private ending");
  await p.keyboard.press("ArrowUp");
  await p.keyboard.press("End");
  await p.keyboard.press("Shift+Home");
  await btn(p,"Ask about selection").click();
  await send(p,"Visualize this");
  await expect(p.locator(".ai-draft img")).toBeVisible({timeout:25000});
  await btn(p,"Show original").click();
  await expect(p.locator(".ai-draft")).toHaveCount(0);
  await btn(p,"Discard").click();
  await btn(p,"Review again").click();
  await expect(p.locator(".ai-draft img")).toBeVisible();
  await send(p,"Make this diagram simpler");
  await expect(p.locator(".suggestion-label")).toHaveCount(2);
  expect(calls[1].refining).toMatchObject(proposal("after",drawing));
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p + :has(> .drawing-node) + p")).toHaveText("Private ending");
  await send(p,"What does this show?");
  await expect.poll(()=>calls.length).toBe(3);
  expect(calls[2].targets[0].content[0]).toContain("flowchart");
  expect(JSON.stringify(calls)).not.toContain("Private");
  expect(JSON.stringify(calls)).not.toContain("<svg");
});

test("native checklist replaces just selected prose on a phone, with undo",async({page:p})=>{
  await p.setViewportSize({width:390,height:844});
  await setup(p,[proposal("replace",tasks)],"Private.");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Draft. Publish.");
  await p.keyboard.press("Shift+Home");
  await btn(p,"Ask about selection").click();
  await send(p,"Turn this into a checklist");
  await expect(editor(p).locator(".ai-removed")).toHaveText("Draft. Publish.");
  await btn(p,"Accept").click();
  await expect(editor(p).locator("li")).toHaveCount(2);
  await expect(editor(p).locator("p").first()).toHaveText("Private.");
  await expect(editor(p).locator("li strong")).toHaveText("Draft");
  await p.keyboard.press("Control+z");
  await expect(editor(p).locator("p")).toHaveText(["Private.","Draft. Publish."]);
});

test("style requests preserve words, marks and unrelated paragraphs",async({page:p})=>{
  await setup(p,[proposal("format",{type:"format",heading:2,align:"center"},
    {type:"format",quote:"June",underline:true,highlight:"Mint",ink:"Blue"})],"Before");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Control+b");
  await p.keyboard.type("June");
  await p.keyboard.press("Control+b");
  await p.keyboard.type(" launch");
  await p.keyboard.press("Shift+Home");
  await btn(p,"Ask about selection").click();
  await send(p,"Center as a heading and highlight June");
  await expect(p.locator(".ai-draft h2")).toHaveCSS("text-align","center");
  await expect(p.locator(".ai-draft h2 strong")).toHaveText("June");
  await btn(p,"Accept").click();
  await expect(editor(p).locator("h2 u")).toHaveText("June");
  await expect(editor(p).locator("h2 [data-wavmo-highlight]")).toHaveAttribute("data-wavmo-highlight","Mint");
  await expect(editor(p).locator("p").first()).toHaveText("Before");
  await p.keyboard.press("Control+z");
  await expect(editor(p).locator("p strong")).toHaveText("June");
  await expect(editor(p).locator("h2")).toHaveCount(0);
});

test("reject unsafe, invalid or unsupported blocks without inserting a partial result",async({page:p})=>{
  const blocks=[{type:"diagram",text:"flowchart TD\nA --> B\nclick A \"https://example.org\""},
    {type:"diagram",text:'pie\n"Yes": 3'}, {type:"math",text:"\\badcommand{"},{type:"htmlBlock",text:"<script>1</script>"}];
  const calls=await setup(p,blocks.map(b=>proposal("after",tasks,b)),"Original");
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
  for(const [i] of blocks.entries()) {
    await send(p,"Add diagram "+i);
    await expect.poll(()=>calls.length).toBe(i+1);
    await expect(p.getByRole("alert").first()).toBeVisible();
    await expect(editor(p)).toHaveText("Original");
    await expect(p.locator(".review-bar")).toHaveCount(0);
  }
});

test("a partial structural change never sends surrounding text through decisions or the new attachment",async({page:p})=>{
  const calls=await setup(p,[proposal("replace",tasks),{kind:"answer",text:"OK"}],"Private. Draft.");
  await p.keyboard.down("Shift");
  for(let i=0;i<6;i++) await p.keyboard.press("ArrowLeft");
  await p.keyboard.up("Shift");
  await btn(p,"Ask about selection").click();
  await send(p,"Turn this into a checklist");
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p").first()).toContainText("Private.");
  await send(p,"Is it clear?");
  await expect.poll(()=>calls.length).toBe(2);
  expect(calls[0].editable[0]).toBe("Draft.");
  expect(calls[1].editable).toContain("Publish");
  expect(JSON.stringify(calls)).not.toContain("Private");
});

test("converting a paragraph keeps native marks and refuses to drop a formatted phrase",async({page:p})=>{
  const calls=await setup(p,[proposal("replace",{type:"checklist",items:[{text:"Publish"}]}),
    proposal("replace",{type:"checklist",items:[{text:"Draft"},{text:"Publish"}]})]);
  await p.keyboard.press("Control+b");
  await p.keyboard.type("Draft");
  await p.keyboard.press("Control+b");
  await p.keyboard.type(" and Publish");
  await p.keyboard.press("Shift+Home");
  await btn(p,"Ask about selection").click();
  await send(p,"Make this a checklist");
  await expect(p.getByText(/couldn’t preserve the formatting/)).toBeVisible();
  await expect(editor(p).locator("strong")).toHaveText("Draft");
  expect(calls[0].targets).toMatchObject([{type:"paragraph",marked:[0]}]);
  await send(p,"Turn this into a checklist, keep Draft");
  await btn(p,"Accept").click();
  await expect(editor(p).locator("li strong")).toHaveText("Draft");
});

test("an accepted diagram can be revised in place without touching the surrounding document",async({page:p})=>{
  const calls=await setup(p,[proposal("after",drawing),proposal("replace",{type:"diagram",text:"flowchart TD\nA[Draft] --> B[Send]"})],"Private.");
  await btn(p,"AI assistant").click();
  await send(p,"Draw a flowchart");
  await btn(p,"Send without text").click();
  await btn(p,"Accept").click({timeout:25000});
  await send(p,"Make it simpler");
  await expect(p.locator(".ai-draft img")).toBeVisible();
  expect(calls[1].targets).toEqual([{type:"diagram",content:[drawing.text]}]);
  expect(calls[1]).not.toHaveProperty("currentDocument");
  expect(JSON.stringify(calls)).not.toContain("Private");
  await btn(p,"Accept").click();
  await expect(editor(p).locator(".drawing-node img")).toHaveCount(1);
  await expect(editor(p).locator("p").first()).toHaveText("Private.");
  await expect.poll(async()=>JSON.stringify(await saved(p))).toContain("B[Send]");
  await p.keyboard.press("Control+z");
  await expect.poll(async()=>JSON.stringify(await saved(p))).toContain("B{Ready?}");
});

const ops=(...ops:unknown[])=>({kind:"proposal",ops});
const add=(after:string)=>({op:"insert",after,blocks:[drawing]});
async function paragraph(p:Page,line:string) {
  await p.keyboard.press("Enter");
  await p.keyboard.insertText(line);
}
async function attach(p:Page) {
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
}

test("refine a section placement, accept, then move the same drawing with one undo",async({page:p})=>{
  const calls=await setup(p,[ops(add("b2")),ops(add("b1")),ops({op:"move",id:"b2",after:"b4"})],"Intro");
  await paragraph(p,"Worked example");
  await paragraph(p,"Python");
  await attach(p);
  await send(p,"Add a diagram above Python");
  await expect(editor(p).locator(".ai-target + p")).toHaveText("Python",{timeout:25000});
  await send(p,"Move it above the example");
  await expect(editor(p).locator(".ai-target + p")).toHaveText("Worked example");
  expect(calls[1].refining).toEqual(ops(add("b2")));
  await btn(p,"Accept").click();
  await expect(editor(p).locator(":has(> .drawing-node) + p")).toHaveText("Worked example");
  await send(p,"Move the diagram to the end");
  await btn(p,"Accept").click();
  expect(calls[2].targets.map((x:any)=>x.type)).toEqual(["paragraph","diagram","paragraph","paragraph"]);
  await expect(editor(p).locator(".drawing-node")).toHaveCount(1);
  await expect(editor(p).locator(":has(> .drawing-node) + p")).toHaveText("");
  await p.keyboard.press("Control+z");
  await expect(editor(p).locator(":has(> .drawing-node) + p")).toHaveText("Worked example");
});

test("cursor insertion splits a paragraph and undo joins it back together",async({page:p})=>{
  const calls=await setup(p,[ops(add("cursor"))],"BeforeAfter");
  for(let i=0;i<5;i++) await p.keyboard.press("ArrowLeft");
  await btn(p,"AI assistant").click();
  await btn(p,"Continue writing at cursor").click();
  await send(p,"Add a diagram here");
  await expect(editor(p).locator(".ai-target img")).toBeVisible({timeout:25000});
  expect(calls[0].targets).toEqual([]);
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p")).toHaveText(["Before","After"]);
  await p.keyboard.press("Control+z");
  await expect(editor(p).locator("p")).toHaveText(["BeforeAfter"]);
});

test("a formula replaces a phrase and keeps both private ends of the sentence local",async({page:p})=>{
  const calls=await setup(p,[ops({op:"edit",id:"b1",text:"$A=\\pi r^2$"}),{kind:"answer",text:"Yes."}],"Private: area here.");
  await p.keyboard.press("ArrowLeft");
  await p.keyboard.down("Shift");
  for(let i=0;i<9;i++) await p.keyboard.press("ArrowLeft");
  await p.keyboard.up("Shift");
  await btn(p,"Ask about selection").click();
  await send(p,"Write this as a formula");
  await expect(editor(p).locator(".ai-target .katex")).toHaveCount(1);
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p")).toHaveCount(1);
  await expect(editor(p).locator("p")).toContainText("Private:");
  await expect(editor(p).locator("p")).not.toContainText("area here");
  await send(p,"Did it work?");
  await expect.poll(()=>calls.length).toBe(2);
  expect(calls[0].targets).toEqual([{type:"paragraph",partial:true,content:[0]}]);
  expect(JSON.stringify(calls)).not.toContain("Private");
});

test("format, checklist and copy correction preview together and undo together",async({page:p})=>{
  await setup(p,[ops({op:"format",id:"b1",quote:"Friday",bold:true},
    {op:"replace",id:"b2",blocks:[tasks]},{op:"edit",id:"b3",text:"The end."})],"Due Friday");
  await paragraph(p,"Draft and publish");
  await paragraph(p,"Teh end.");
  await attach(p);
  await send(p,"Bold Friday, make the steps a checklist and fix the typo");
  await expect(editor(p).locator(".ai-target")).toHaveCount(3);
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p strong").first()).toHaveText("Friday");
  await expect(editor(p).locator("li")).toHaveCount(2);
  await expect(editor(p).locator("p").last()).toHaveText("The end.");
  await p.keyboard.press("Control+z");
  await expect(editor(p).locator("p")).toHaveText(["Due Friday","Draft and publish","Teh end."]);
  await expect(editor(p).locator("strong")).toHaveCount(0);
});

test("ambiguous and overlapping targets reject the entire proposal",async({page:p})=>{
  const replace={op:"replace",id:"b1",blocks:[tasks]};
  const calls=await setup(p,[ops(add("end"),{...replace,quote:"plan"}),ops(replace,replace)],"plan a plan");
  await attach(p);
  for(const prompt of ["Change plan","Replace the list"]) {
    await send(p,prompt);
    await expect(p.getByRole("alert").first()).toBeVisible();
    await expect(editor(p)).toHaveText("plan a plan");
    await expect(p.locator(".review-bar")).toHaveCount(0);
  }
  expect(calls).toHaveLength(2);
});

test("an outline is a chat answer until explicitly previewed locally",async({page:p})=>{
  const calls=await setup(p,[{kind:"answer",text:"## Outline\n\n1. Where\n2. Why"}]);
  await btn(p,"AI assistant").click();
  await send(p,"Outline it");
  await btn(p,"Add to document").click();
  await expect(editor(p).locator(".ai-target ol li")).toHaveCount(2);
  await btn(p,"Accept").click();
  await expect(editor(p).locator("h2")).toHaveText("Outline");
  expect(calls).toHaveLength(1);
});

test("fixing a comment uses the anchored suggestion locally and requires review",async({page:p})=>{
  const calls=await setup(p,[{kind:"review",text:"Be specific.",notes:[{id:0,quote:"soon",comment:"Be precise.",replacement:"promptly"},{id:0,quote:"Send",comment:"Who should send it?"}]}],"Private. Send soon.");
  await attach(p);
  await send(p,"Comment on this");
  await btn(p,"Fix this").click();
  await expect(btn(p,"Accept")).toBeVisible();
  expect(calls).toHaveLength(1);
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("Private. Send promptly.");
});

test("accepting a comment keeps the document and remaining comments available",async({page:p})=>{
  const calls=await setup(p,[{kind:"review",text:"Clarify.",notes:[
    {id:0,quote:"soon",comment:"Shorter.",replacement:"now"},{id:1,quote:"there",comment:"More natural.",replacement:"at that spot"}]},
    {kind:"answer",text:"Yes."}],"Send it soon.");
  await paragraph(p,"Meet there.");
  await attach(p);
  await send(p,"What is unclear?");
  await btn(p,"Fix this").first().click();
  await btn(p,"Accept").click();
  await expect(btn(p,"Fix this")).toHaveCount(1);
  await btn(p,"Fix this").click();
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p")).toHaveText(["Send it now.","Meet at that spot."]);
  await send(p,"Is it clear?");
  await expect.poll(()=>calls.length).toBe(2);
  expect(calls[1].editable).toEqual(["Send it now.","Meet at that spot."]);
});

test("undo restores exact comment actions in a marked paragraph",async({page:p})=>{
  const calls=await setup(p,[{kind:"review",text:"Be direct.",notes:[
    {id:1,quote:"every single day",comment:"Cut single.",replacement:"every day"},
    {id:2,quote:"in order to write",comment:"Drop filler.",replacement:"to write"}]}],"Set time aside ");
  await p.keyboard.press("Control+b");
  await p.keyboard.type("every single day");
  await p.keyboard.press("Control+b");
  await p.keyboard.type(" in order to write.");
  await attach(p);
  await send(p,"Review this.");
  await expect(btn(p,"Fix this")).toHaveCount(2);
  for(let i=0;i<2;i++) {
    await btn(p,"Fix this").first().click();
    await btn(p,"Accept").click();
  }
  await expect(editor(p).locator("strong")).toHaveText("every day");
  await expect(editor(p)).toHaveText("Set time aside every day to write.");
  await p.keyboard.press("Control+z");
  await p.keyboard.press("Control+z");
  await expect(editor(p).locator("strong")).toHaveText("every single day");
  await expect(btn(p,"Fix this")).toHaveCount(2);
  await btn(p,"Fix this").last().click();
  await btn(p,"Discard").click();
  await expect(editor(p)).toHaveText("Set time aside every single day in order to write.");
  expect(calls).toHaveLength(1);
});

test("inline maths from a plain edit still becomes a formula without losing bold text",async({page:p})=>{
  await setup(p,[{kind:"edit",changes:[{id:0,text:"$\\pi r^2$"}]}],"The ");
  await p.keyboard.press("Control+b");
  await p.keyboard.type("area of a circle");
  await p.keyboard.press("Control+b");
  await p.keyboard.type(" is pi times the radius squared, so");
  for(let i=0;i<4;i++) await p.keyboard.press("ArrowLeft");
  await p.keyboard.down("Shift");
  for(const _ of "pi times the radius squared") await p.keyboard.press("ArrowLeft");
  await p.keyboard.up("Shift");
  await btn(p,"Ask about selection").click();
  await send(p,"write this as a formula");
  await expect(editor(p).locator(".ai-target .katex")).toHaveCount(1);
  await btn(p,"Accept").click();
  await expect(editor(p).locator("strong")).toHaveText("area of a circle");
  await expect(editor(p).locator(".math-inline")).toHaveCount(1);
  await p.keyboard.press("Control+z");
  await expect(editor(p)).toHaveText("The area of a circle is pi times the radius squared, so");
});

test("formatting and an inline formula in one paragraph share a preview and undo",async({page:p})=>{
  await setup(p,[ops({op:"format",id:"b1",quote:"Friday",bold:true},
    {op:"edit",id:"b1",quote:"x squared",text:"$x^2$"})],"Friday: x squared.");
  await attach(p);
  await send(p,"Bold the date and turn the expression into maths");
  await expect(p.locator(".ai-target strong")).toHaveText("Friday");
  await expect(p.locator(".ai-target .katex")).toHaveCount(1);
  await btn(p,"Accept").click();
  await expect(editor(p).locator("strong")).toHaveText("Friday");
  await expect(editor(p).locator(".math-inline")).toHaveCount(1);
  await p.keyboard.press("Control+z");
  await expect(editor(p)).toHaveText("Friday: x squared.");
  await expect(editor(p).locator("strong")).toHaveCount(0);
});

test("hand editing a generated drawing revokes replacement permission without exposing the scene",async({page:p})=>{
  const calls=await setup(p,[ops(add("end")),proposal("replace",drawing)]);
  await btn(p,"AI assistant").click();
  await send(p,"Draw a flowchart");
  await btn(p,"Accept").click({timeout:25000});
  await btn(p,"Close assistant").click();
  const image=editor(p).locator(".drawing-node img");
  const original=await image.getAttribute("src");
  await image.click();
  await btn(p,"Pen").click();
  const paper=(await p.locator(".drawing-paper").boundingBox())!;
  await p.mouse.move(paper.x+35,paper.y+30);
  await p.mouse.down();
  await p.mouse.move(paper.x+95,paper.y+65,{steps:6});
  await p.mouse.up();
  await btn(p,"Back to writing").click();
  await expect(image).not.toHaveAttribute("src",original!);
  const custom=await image.getAttribute("src");
  await p.reload();
  await expect(image).toHaveAttribute("src",custom!);
  await btn(p,"AI assistant").click();
  await expect(p.getByLabel("Message",{exact:true})).toBeEditable();
  // A manual edit releases the generated attachment after the fingerprint check.
  await expect(btn(p,"Attach")).toBeEnabled();
  await expect(btn(p,"Remove context")).toHaveCount(0);
  await attachToChat(p,"Attach document");
  await send(p,"Replace that flowchart");
  await expect(p.locator(".desk-chat [role=alert]")).toBeVisible();
  expect(calls[1].targets[0].type).toBe("protectedDrawing");
  expect(JSON.stringify(calls[1].targets)).not.toMatch(/<svg|flowchart TD|elements/);
  await expect(image).toHaveAttribute("src",custom!);
  await expect(p.locator(".review-bar")).toHaveCount(0);
});
