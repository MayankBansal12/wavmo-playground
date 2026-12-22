import {expect,test,type Page} from "@playwright/test";

const btn=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const editor=(p:Page)=>p.locator(".prose");
const message=(p:Page)=>p.getByLabel("Message",{exact:true});
const proposal=(placement:string,...blocks:unknown[])=>({kind:"blocks",explanation:"Here’s a proposal.",placement,blocks});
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
  expect(calls[0].structure).toBe("after");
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
  expect(calls[1].refining).toMatchObject({kind:"blocks",placement:"after",blocks:[drawing]});
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p + :has(> .drawing-node) + p")).toHaveText("Private ending");
  await send(p,"What does this show?");
  await expect.poll(()=>calls.length).toBe(3);
  expect(calls[2].currentDocument).toContain("flowchart");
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
  await btn(p,"Attach document").click();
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
  expect(calls[0].currentDocument).toBe("Draft.");
  expect(calls[1].currentDocument).toContain("Publish");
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
  expect(calls[0].structure).toBe("replace");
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
  expect(calls[1].blockKind).toBe("diagram");
  expect(calls[1].currentDocument).toBe(drawing.text);
  expect(JSON.stringify(calls)).not.toContain("Private");
  await btn(p,"Accept").click();
  await expect(editor(p).locator(".drawing-node img")).toHaveCount(1);
  await expect(editor(p).locator("p").first()).toHaveText("Private.");
  await expect.poll(async()=>JSON.stringify(await saved(p))).toContain("B[Send]");
  await p.keyboard.press("Control+z");
  await expect.poll(async()=>JSON.stringify(await saved(p))).toContain("B{Ready?}");
});
