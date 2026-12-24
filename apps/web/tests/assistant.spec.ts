import {attach as attachToChat} from "./attach";
import { expect, test, type Page } from "@playwright/test";

const button=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const prose=(p:Page)=>p.locator(".prose");
const edit=(...texts:string[])=>({kind:"edit",changes:texts.map((text,id)=>({id,text}))});
async function start(p:Page,text="") {
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused({timeout:20000});
  if(text) await p.keyboard.type(text);
}
async function ask(p:Page,prompt="Rewrite this",attach=false) {
  await button(p,"Ask Ink").click();
  const message=p.getByLabel("Message");
  await expect(message).toBeEditable();
  if(attach) await attachToChat(p,"Attach document");
  await message.fill(prompt);
  await message.press("Enter");
}
async function saved(p:Page) {
  return p.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{
      const open=indexedDB.open("wavmo-editor");
      open.onsuccess=()=>resolve(open.result);
    });
    const req=db.transaction("kv").objectStore("kv").get("doc");
    return new Promise(resolve=>{req.onsuccess=()=>resolve(req.result);});
  });
}

test("an answer has no editor actions or implicit document access",async({page:p})=>{
  let sent;
  await p.route("**/api/chat",r=>{
    sent=r.request().postDataJSON();
    return r.fulfill({json:{kind:"answer",text:"Try a more specific verb."}});
  });
  await start(p,"Private words");
  await ask(p,"Any tips?");
  await expect(p.locator(".desk-chat header")).toContainText("Ink");
  await expect(p.locator(".desk-chat header .ink-mascot")).toBeVisible();
  await button(p,"Send without text").click();
  await expect(p.locator(".reply")).toHaveText("Try a more specific verb.");
  await expect(p.locator(".reply .ink-mascot")).toBeVisible();
  expect(sent).toMatchObject({editable:[]});
  expect(sent).not.toHaveProperty("currentDocument");
  await expect(p.locator(".review-bar")).toHaveCount(0);
  await expect(prose(p)).toHaveText("Private words");
});

test("exact repeated passage, reversible preview, focus, one undo and autosave",async({page:p})=>{
  let sent;
  await p.route("**/api/chat",r=>{
    sent=r.request().postDataJSON();
    return r.fulfill({json:edit("Clear now.")});
  });
  await start(p,"Too long.");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Too long.");
  await p.keyboard.press("Shift+Home");
  await ask(p);
  await expect(p.locator(".ai-added").first()).toBeVisible();
  expect(sent).toMatchObject({targets:[{type:"paragraph",content:[0]}],editable:["Too long."]});
  await button(p,"Show original").click();
  await expect(prose(p).locator("p")).toHaveText(["Too long.","Too long."]);
  await button(p,"Show suggestion").click();
  await expect(prose(p).locator("p").last().locator(".ai-added")).toHaveText("Clear now.");
  await expect(prose(p).locator(".ai-removed")).toHaveText("Too long.");
  await expect.poll(()=>saved(p)).toMatchObject({content:[{}, {content:[{text:"Too long."}]}]});
  await button(p,"Accept").click();
  await expect(prose(p)).toBeFocused();
  await expect(prose(p).locator("p")).toHaveText(["Too long.","Clear now."]);
  await p.keyboard.type("!");
  await p.keyboard.press("Control+z");
  await expect(prose(p).locator("p").last()).toHaveText("Clear now.");
  await p.keyboard.press("Control+z");
  await expect(prose(p).locator("p").last()).toHaveText("Too long.");
  await p.keyboard.press("Control+Shift+z");
  await expect(prose(p).locator("p").last()).toHaveText("Clear now.");
  await p.reload();
  await expect(prose(p).locator("p")).toHaveText(["Too long.","Clear now."]);
});

test("a formatted draft preserves bold text and inline math through one transaction",async({page:p})=>{
  let editable;
  await p.route("**/api/chat",r=>{
    editable=r.request().postDataJSON().editable;
    return r.fulfill({json:edit("Fresh"," energy is "," today.")});
  });
  await start(p);
  await p.keyboard.press("Control+b");
  await p.keyboard.type("Old");
  await p.keyboard.press("Control+b");
  await p.keyboard.type(" energy was $E=mc^2$ yesterday.");
  await expect(prose(p).locator(".katex")).toBeVisible();
  await ask(p,"Rewrite this",true);
  await expect(button(p,"Accept all")).toBeVisible();
  expect(editable).toEqual(["Old"," energy was "," yesterday."]);
  await expect(prose(p).locator("strong .ai-current").first()).toBeVisible();
  await button(p,"Next change").click();
  await expect(prose(p).locator("strong .ai-current")).toHaveCount(0);
  await expect(p.locator(".review-nav")).toContainText("2 / 3");
  await button(p,"Accept all").click();
  await expect(prose(p).locator("strong")).toHaveText("Fresh");
  await expect(prose(p).locator(".katex")).toBeVisible();
  await expect(prose(p)).toContainText("today.");
  await expect(prose(p)).toBeFocused();
  await p.keyboard.press("Control+z");
  await expect(prose(p).locator("strong")).toHaveText("Old");
  await expect(prose(p)).toContainText("yesterday.");
});

test("a late reply cannot replace newer writing",async({page:p})=>{
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  await p.route("**/api/chat",async r=>{await hold;await r.fulfill({json:edit("Too late")});});
  await start(p,"Before");
  await ask(p,"Rewrite",true);
  await expect(p.locator(".reply")).toContainText("Ink is thinking…");
  await prose(p).click();
  await p.keyboard.press("End");
  await p.keyboard.type(" and after");
  release();
  await expect(p.locator(".reply")).toContainText("Draft changed");
  await expect(p.locator(".review-bar")).toHaveCount(0);
  await expect(prose(p)).toHaveText("Before and after");
});

test("closing review and switching files keeps the proposal only with its source",async({page:p})=>{
  await p.route("**/api/chat",r=>r.fulfill({json:edit("Better")}));
  await start(p,"Original draft");
  await ask(p,"Tighten",true);
  await expect(button(p,"Accept")).toBeVisible();
  await button(p,"Close assistant").click();
  await expect(prose(p)).toHaveText("Original draft");
  await button(p,"Create document").click();
  await expect(prose(p)).toHaveText("");
  await button(p,"Ask Ink").click();
  await expect(p.locator(".chat-welcome")).toBeVisible();
  await expect(p.locator(".chat-turn")).toHaveCount(0);
  await button(p,"All documents").click();
  await button(p,"Open Original draft").click();
  await expect(prose(p)).toHaveText("Original draft");
  await button(p,"Ask Ink").click();
  await button(p,"Review in editor").click();
  await button(p,"Discard").click();
  await expect(prose(p)).toBeFocused();
  await expect(prose(p)).toHaveText("Original draft");
  await expect(p.locator(".reply")).toContainText("Discarded");
});

test("mobile review replaces the overlay, and drafts plain paragraphs on an empty page",async({page:p})=>{
  await p.setViewportSize({width:375,height:720});
  await p.route("**/api/chat",r=>r.fulfill({json:{kind:"draft",text:"Morning.\nNight."}}));
  await start(p);
  await ask(p,"Write two lines.");
  await expect(button(p,"Accept")).toBeVisible();
  await expect(p.locator(".desk-chat")).toBeHidden();
  expect(await p.locator(".desk-main").evaluate(el=>(el as HTMLElement).inert)).toBe(false);
  await expect(p.locator(".review-modes")).toHaveCount(0);
  await expect(prose(p).locator(".ai-draft p")).toHaveText(["Morning.","Night."]);
  await expect(p.locator(".starter-slot")).toBeHidden();
  await button(p,"Accept").click();
  await expect(prose(p)).toBeFocused();
  await expect(prose(p).locator("p")).toHaveText(["Morning.","Night."]);
  await p.keyboard.press("Control+z");
  await expect(prose(p)).toHaveText("");
});

test("invalid edit IDs leave the prompt and document intact",async({page:p})=>{
  await p.route("**/api/chat",r=>r.fulfill({json:{kind:"edit",changes:[{id:2,text:"Outside"}]}}));
  await start(p,"Safe");
  await ask(p,"Rewrite",true);
  await expect(p.locator(".desk-chat [role=alert]")).toContainText("prompt");
  await expect(p.getByLabel("Message")).toHaveValue("Rewrite");
  await expect(prose(p)).toHaveText("Safe");
  await expect(p.locator(".review-bar")).toHaveCount(0);
});

test("a sample edit leaves drawings, math, code and HTML unchanged",async({page:p})=>{
  await p.goto("/playground");
  await expect(prose(p).locator("h1")).toHaveText("Welcome to Inkwrite");
  // Let Tiptap normalize the seed JSON (e.g. content: [] on a blank
  // paragraph) through an ordinary autosave before comparing snapshots.
  await prose(p).locator("h1").click();
  await p.keyboard.press("End");
  await p.keyboard.type("!");
  await expect.poll(async()=>JSON.stringify(await saved(p))).toContain("Welcome to Inkwrite!");
  const before=await saved(p) as {content:{type:string}[]};
  await p.route("**/api/chat",r=>r.fulfill({json:edit("Writing by the sea")}));
  await ask(p,"Rewrite the heading",true);
  await expect(button(p,"Accept")).toBeVisible();
  await button(p,"Show original").focus();
  await p.keyboard.press("Control+Enter");
  await expect(prose(p).locator("h1")).toHaveText("Writing by the sea");
  await expect(prose(p).locator(".math-inline .katex")).toBeVisible();
  await expect(prose(p).locator(".code-node .hljs-keyword").first()).toBeVisible();
  await expect(prose(p).locator(".html-node iframe")).toBeVisible();
  await expect(prose(p).locator(".drawing-node img")).toBeVisible();
  await expect.poll(async()=>JSON.stringify(await saved(p))).toContain("Writing by the sea");
  const after=await saved(p) as typeof before;
  expect(after.content.slice(1)).toEqual(before.content.slice(1));
});

test("editing the original invalidates an open suggestion",async({page:p})=>{
  await p.route("**/api/chat",r=>r.fulfill({json:edit("Proposed text")}));
  await start(p,"Source");
  await ask(p,"Rewrite",true);
  await button(p,"Show original").click();
  await prose(p).click();
  await p.keyboard.press("End");
  await p.keyboard.type(" updated");
  await expect(prose(p)).toHaveText("Source updated");
  await expect(p.locator(".review-bar")).toHaveCount(0);
  await expect(p.locator(".reply")).toContainText("Draft changed");
});

test("stopping a request retains the prompt and never applies a late proposal",async({page:p})=>{
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  await p.route("**/api/chat",async r=>{await hold;await r.fulfill({json:edit("Too late")});});
  await start(p,"Keep this");
  await ask(p,"Rewrite",true);
  await button(p,"Stop response").click();
  release();
  await expect(p.getByLabel("Message")).toHaveValue("Rewrite");
  await expect(p.locator(".chat-turn")).toHaveCount(0);
  await expect(prose(p)).toHaveText("Keep this");
});

test("independent proofreading decisions rebase later changes and replay the remainder",async({page:p})=>{
  let calls=0;
  await p.route("**/api/chat",r=>{
    calls++;
    return r.fulfill({json:{...edit("A lazy dog sees the moon."),kind:"proofread"}});
  });
  await start(p,"A very lazy dog saw teh moon.");
  await ask(p,"Proofread",true);
  await expect(p.locator(".review-nav")).toContainText("1 / 3");
  await button(p,"Apply change").click();
  await expect(p.locator(".review-nav")).toContainText("1 / 2");
  await button(p,"Show original").click();
  await expect(prose(p)).toHaveText("A lazy dog saw teh moon.");
  await button(p,"Show suggestion").click();
  await button(p,"Reject change").click();
  await button(p,"Accept").click();
  await expect(prose(p)).toHaveText("A lazy dog saw the moon.");
  await expect(p.locator(".reply")).toContainText("Partially accepted");
  await p.reload();
  await expect(prose(p)).toHaveText("A lazy dog saw the moon.");
  await button(p,"Ask Ink").click();
  await button(p,"Review again").click();
  await expect(prose(p).locator(".ai-removed")).toHaveText("saw");
  await button(p,"Accept").click();
  await expect(prose(p)).toHaveText("A lazy dog sees the moon.");
  expect(calls).toBe(1);
});

test("discard all, inspect an older comparison, replay after undo and protect newer writing",async({page:p})=>{
  let calls=0;
  await p.route("**/api/chat",r=>r.fulfill({json:++calls===1?edit("The bird can also fly"):{kind:"review",text:"Strong opening."}}));
  await start(p,"teh bird can fly");
  await ask(p,"Fix this",true);
  await button(p,"Discard all").click();
  await expect(prose(p)).toHaveText("teh bird can fly");
  await p.getByLabel("Message").fill("Review the opening");
  await p.getByLabel("Message").press("Enter");
  await expect(p.locator(".reply").last()).toContainText("Strong opening.");
  await expect(p.locator(".review-bar")).toHaveCount(0);
  await p.getByText("View changes").click();
  await expect(p.locator(".saved-diff del")).toHaveText("teh");
  await expect(p.locator(".saved-diff ins")).toHaveCount(2);
  await button(p,"Review again").click();
  await button(p,"Accept all").click();
  await expect(prose(p)).toHaveText("The bird can also fly");
  await expect(p.locator(".reply").last()).toContainText("Strong opening.");
  await expect(prose(p)).toBeFocused();
  await p.keyboard.press("Control+z");
  await expect(prose(p)).toHaveText("teh bird can fly");
  await button(p,"Review again").click();
  await button(p,"Accept all").click();
  await expect(prose(p)).toBeFocused();
  await p.keyboard.press("Control+z");
  await p.keyboard.press("End");
  await p.keyboard.type(" away");
  await expect(button(p,"Review again")).toHaveCount(0);
  await expect(p.locator(".saved-diff del")).toHaveText("teh");
  expect(calls).toBe(2);
});

test("new prose can be appended without sending or overwriting the existing draft",async({page:p})=>{
  let sent;
  await p.route("**/api/chat",r=>{
    sent=r.request().postDataJSON();
    return r.fulfill({json:{kind:"draft",text:"A new start.\nAnother line."}});
  });
  await start(p,"Private notes");
  await ask(p,"Write a first draft about spring");
  await button(p,"Send without text").click();
  await expect(prose(p).locator(".ai-added")).toContainText("A new start.");
  expect(sent).toMatchObject({editable:[]});
  expect(sent).not.toHaveProperty("currentDocument");
  await button(p,"Show original").click();
  await expect(prose(p)).toHaveText("Private notes");
  await button(p,"Accept").click();
  await expect(prose(p).locator("p")).toHaveText(["Private notes","A new start.","Another line."]);
  await expect(prose(p)).toBeFocused();
  await p.keyboard.press("Control+z");
  await expect(prose(p)).toHaveText("Private notes");
});
