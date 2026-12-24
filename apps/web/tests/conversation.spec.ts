import {attach as attachToChat} from "./attach";
import {expect,test,type Page} from "@playwright/test";

const btn=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const editor=(p:Page)=>p.locator(".prose");
const message=(p:Page)=>p.getByLabel("Message",{exact:true});
const answer=(text:string)=>({kind:"answer",text});
const edit=(text:string)=>({kind:"edit",changes:[{id:0,text}]});

async function setup(p:Page,text:string,replies:unknown[]){
  const calls:Record<string,any>[]=[];
  await p.route("**/api/chat",r=>{
    calls.push(r.request().postDataJSON());
    return r.fulfill({json:replies.shift()??answer("OK")});
  });
  await p.goto("/playground?start=blank");
  await expect(editor(p)).toBeFocused({timeout:20000});
  if(text) await p.keyboard.type(text);
  return calls;
}

async function send(p:Page,prompt:string) {
  // The panel opens before IndexedDB has restored its previous turns.
  await expect(message(p)).toBeEnabled();
  const n=await p.locator(".chat-turn").count();
  await message(p).fill(prompt);
  await message(p).press("Enter");
  if(await btn(p,"Send without text").isVisible()) await btn(p,"Send without text").click();
  await expect(p.locator(".chat-turn")).toHaveCount(n+1);
  await expect(p.getByTitle("Stop response")).toHaveCount(0);
}

test("refining an isolated passage retains versions and scoped decisions",async({page:p})=>{
  const calls=await setup(p,"Private opening.",[edit("A gentler sentence."),edit("Gentler."),answer("I see.")]);
  await p.keyboard.press("Enter");
  await p.keyboard.type("The original sentence.");
  await p.keyboard.press("Shift+Home");
  await btn(p,"Ask about selection").click();
  await send(p,"Rewrite");
  await btn(p,"Shorter").click();
  await expect(p.locator(".suggestion-label")).toHaveCount(2);
  expect(calls[1].refining.changes).toEqual([{id:0,text:"A gentler sentence."}]);
  expect(calls[1].history[0].prompt).toBe("Rewrite");
  expect(calls[1].editable).toEqual(["The original sentence."]);
  await btn(p,"Preview this version").click();
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p").last()).toHaveText("A gentler sentence.");
  await send(p,"Why this word?");
  expect(calls[2].history[0].outcome).toBe("Accepted");
  expect(calls[2].editable).toEqual(["A gentler sentence."]);
  expect(JSON.stringify(calls)).not.toContain("Private opening");
  await p.getByTitle("Remove context").click();
  await send(p,"Something else");
  expect(calls[3].history).toEqual([]);
  expect(calls[3].editable).toEqual([]);
});

test("refinements contain only pending changes and a failed retry keeps the preview",async({page:p})=>{
  const calls=await setup(p,"I really like the blue sky.",[edit("I like the red sky."),{kind:"edit",changes:[]}]);
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
  await send(p,"Make edits");
  await btn(p,"Reject change").click();
  await message(p).fill("More natural");
  await message(p).press("Enter");
  await expect(p.locator(".desk-chat [role=alert]")).toContainText("prompt");
  expect(calls[1].refining.changes).toEqual([{id:0,text:"I really like the red sky."}]);
  expect(calls[1].history[0].decisions[0]).toContain("Rejected");
  await expect(message(p)).toHaveValue("More natural");
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("I really like the red sky.");
});

test("new conversations isolate memory and preserve document preferences and drafts",async({page:p})=>{
  const calls=await setup(p,"Private notes",[answer("First idea")]);
  await btn(p,"AI assistant").click();
  await send(p,"First prompt");
  await btn(p,"Regenerate response").click();
  await expect(p.locator(".chat-turn")).toHaveCount(2);
  expect(calls[1].regenerate).toBe(true);
  expect(calls[1].history[0].reply).toBe("First idea");
  await message(p).fill("Unsent");
  await btn(p,"Conversations and preferences").click();
  await btn(p,"Writing preferences").click();
  await p.getByLabel("Writing preferences").fill("British English");
  await btn(p,"Save preferences").click();
  await btn(p,"Conversations and preferences").click();
  await btn(p,"New conversation").click();
  await expect(message(p)).toHaveValue("");
  await send(p,"New prompt");
  expect(calls[2].sessionId).not.toBe(calls[1].sessionId);
  expect(calls[2].preferences).toBe("British English");
  expect(calls[2].history).toEqual([]);
  await p.reload();
  await btn(p,"AI assistant").click();
  await btn(p,"Conversations and preferences").click();
  await btn(p,"First prompt").click();
  await expect(message(p)).toHaveValue("Unsent");
  await expect(p.locator(".chat-turn")).toHaveCount(2);
});

test("inserted paragraphs respect a pinned cursor and undo together",async({page:p})=>{
  const calls=await setup(p,"Start end",[{kind:"insert",text:" middle.\nNext"}]);
  for(let i=0;i<4;i++) await p.keyboard.press("ArrowLeft");
  await btn(p,"AI assistant").click();
  await btn(p,"Continue writing at cursor").click();
  await send(p,"Continue writing");
  expect(calls[0].cursor).toEqual({before:"Start",after:" end"});
  expect(calls[0].editable).toEqual([]);
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p")).toHaveText(["Start middle.","Next end"]);
  await expect(editor(p)).toBeFocused();
  await p.keyboard.press("Control+z");
  await expect(editor(p)).toHaveText("Start end");
});

test("clickable feedback highlights the exact source and stays in chat",async({page:p})=>{
  const calls=await setup(p,"A clear day.",[{kind:"review",text:"Strong.",notes:[
    {id:0,quote:"clear",comment:"Be more precise."},{id:0,quote:"missing",comment:"Invalid"}
  ]}]);
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
  await send(p,"Review");
  await expect(p.locator(".review-note")).toHaveCount(1);
  await p.locator(".review-note").click();
  await expect.poll(()=>p.evaluate(()=>getSelection()?.toString())).toBe("clear");
  await p.keyboard.press("End");
  await expect(btn(p,"Insert at cursor")).toHaveCount(0);
  await expect(editor(p)).toHaveText("A clear day.");
  expect(calls).toHaveLength(1);
});

test("reference attachment is explicit, read-only and detachable",async({page:p})=>{
  const calls=await setup(p,"Reference notes",[answer("Reference response")]);
  await btn(p,"Create document").click();
  await expect(editor(p)).toHaveText("");
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Reference another document");
  await btn(p,"Reference notes").click();
  await send(p,"What does this say?");
  expect(calls[0].reference).toBe("Reference notes");
  expect(calls[0].editable).toEqual([""]);
  await p.getByTitle("Remove reference").click();
  await send(p,"Hello");
  expect(calls[1].history).toEqual([]);
  expect(calls[1].reference).toBeUndefined();
});

test("phone can refine a suggestion and return to writing",async({page:p})=>{
  await p.setViewportSize({width:375,height:700});
  await setup(p,"Before",[edit("After"),edit("Better")]);
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
  await send(p,"Rewrite");
  await btn(p,"Refine").click();
  await expect(message(p)).toBeFocused();
  await send(p,"Warmer");
  await expect(p.locator(".desk-chat")).toBeHidden();
  await btn(p,"Accept").click();
  await expect(editor(p)).toBeFocused();
  await expect(editor(p)).toHaveText("Better");
});

test("an interrupted stream keeps the prompt and the previous version",async({page:p})=>{
  await setup(p,"Before",[edit("After")]);
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
  await send(p,"Rewrite");
  await p.route("**/api/chat",route=>route.fulfill({
    contentType:"application/x-ndjson",body:'{"text":"Unfinished"}\n'
  }),{times:1});
  await message(p).fill("Explain your choice");
  await message(p).press("Enter");
  await expect(p.locator(".desk-chat [role=alert]")).toContainText("prompt");
  await expect(message(p)).toHaveValue("Explain your choice");
  await expect(p.locator(".chat-turn")).toHaveCount(1);
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("After");
});

test("follow-ups to new prose include just the inserted paragraphs and six recent turns",async({page:p})=>{
  const calls=await setup(p,"Private opening.",[{kind:"draft",text:"New sentence.\nAnother one."}]);
  await btn(p,"AI assistant").click();
  await send(p,"Write a first draft");
  await btn(p,"Accept").click();
  await expect(editor(p).locator("p")).toHaveText(["Private opening.","New sentence.","Another one."]);
  for(let i=1;i<=7;i++) await send(p,"Question "+i);
  expect(calls[1].editable).toEqual(["New sentence.","Another one."]);
  expect(calls[1].history[0].outcome).toBe("Accepted");
  expect(calls[7].history).toHaveLength(6);
  expect(calls[7].history[0].prompt).toBe("Question 1");
  expect(JSON.stringify(calls)).not.toContain("Private opening");
});

const attach=async(p:Page)=>{
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
};
const proofread=(text:string)=>({...edit(text),kind:"proofread"});

test("local replay does not authorize resending detached writing",async({page:p})=>{
  const calls=await setup(p,"Secret. Blue sky.",[edit("Secret. Red sky.")]);
  await attach(p);
  await send(p,"Change the colour");
  await btn(p,"Discard").click();
  await p.getByTitle("Remove context").click();
  await editor(p).click();
  await p.keyboard.press("End");
  for(let i=0;i<9;i++) await p.keyboard.press("Shift+ArrowLeft");
  await btn(p,"Ask about selection").click();
  await btn(p,"Review again").click();
  await expect(btn(p,"Shorter")).toHaveCount(0);
  await expect(btn(p,"Reattach document")).toBeVisible();
  await btn(p,"Discard").click();
  await send(p,"Review the selection");
  expect(calls).toHaveLength(2);
  expect(JSON.stringify(calls[1])).not.toContain("Secret");
});

test("a moved cursor snapshot cannot authorize insertion or replay",async({page:p})=>{
  const calls=await setup(p,"Start end",[{kind:"insert",text:" middle"}]);
  for(let i=0;i<4;i++) await p.keyboard.press("ArrowLeft");
  await btn(p,"AI assistant").click();
  await btn(p,"Continue writing at cursor").click();
  await expect(btn(p,"Proofread")).toHaveCount(0);
  await editor(p).focus();
  await p.keyboard.press("Control+Home");
  await p.keyboard.insertText("Preface: ");
  await expect(editor(p)).toHaveText("Preface: Start end");
  await message(p).fill("Continue writing");
  await message(p).press("Enter");
  await expect(p.locator(".desk-chat [role=alert]")).toContainText("cursor");
  await expect(btn(p,"Review again")).toHaveCount(0);
  expect(calls).toHaveLength(0);
  await btn(p,"Update cursor").click();
  await expect(message(p)).toBeFocused();
  await expect(message(p)).toHaveValue("Continue writing");
  await message(p).press("Enter");
  await expect(btn(p,"Accept")).toBeVisible();
  expect(calls[0].cursor).toEqual({before:"Preface: ",after:"Start end"});
});

test("one word join is a single proofreading decision",async({page:p})=>{
  await setup(p,"She can not go.",[proofread("She cannot go.")]);
  await attach(p);
  await send(p,"Proofread");
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("She cannot go.");
});

test("accepting shared-boundary insertions in reverse preserves order and marks",async({page:p})=>{
  await setup(p,"Hello ",[{kind:"edit",changes:[{id:0,text:"Hello there "},{id:1,text:"dear friend"}]}]);
  await p.keyboard.press("Control+b");
  await p.keyboard.type("friend");
  await attach(p);
  await send(p,"Rewrite");
  await btn(p,"Next change").click();
  await btn(p,"Apply change").click();
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("Hello there dear friend");
  await expect(editor(p).locator("strong")).toHaveText("dear friend");
});

test("reopening a pending review keeps rejections and the proofreading constraint",async({page:p})=>{
  const calls=await setup(p,"I saw teh dog.",[proofread("We saw the dog."),answer("Spelling")]);
  await attach(p);
  await send(p,"Proofread");
  await btn(p,"Reject change").click();
  await btn(p,"Close assistant").click();
  await btn(p,"AI assistant").click();
  await btn(p,"Resume review").click();
  await expect(editor(p).locator(".ai-added")).toHaveText(["the"]);
  await send(p,"Why?");
  expect(calls[1].refining).toEqual({kind:"proofread",changes:[{id:0,text:"I saw the dog."}]});
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("I saw the dog.");
});

test("stale tab typing cannot erase another tab's conversation",async({page:p})=>{
  await setup(p,"Notes",[]);
  await btn(p,"AI assistant").click();
  await send(p,"First");
  const other=await p.context().newPage();
  await other.goto("/playground");
  await btn(other,"AI assistant").click();
  await expect(other.locator(".chat-turn")).toHaveCount(1);
  await send(p,"Second");
  await message(other).fill("Separate thought");
  await expect(other.locator(".desk-chat")).toContainText("another tab");
  await p.reload();
  await btn(p,"AI assistant").click();
  await expect(p.locator(".chat-turn")).toHaveCount(2);
  await other.close();
  await btn(p,"Conversations and preferences").click();
  await p.getByRole("button",{name:/From another tab/}).click();
  await expect(message(p)).toHaveValue("Separate thought");
  await expect(p.locator(".chat-turn")).toHaveCount(1);
  await btn(p,"Conversations and preferences").click();
  await p.locator(".chat-options button:enabled").filter({hasText:"First"}).click();
  await expect(p.locator(".chat-turn")).toHaveCount(2);
});

test("a first draft remembers the audience and outline from planning",async({page:p})=>{
  const calls=await setup(p,"Other private writing",[answer("Part one: tide. Part two: sail."),{kind:"draft",text:"The tide rose."}]);
  await btn(p,"AI assistant").click();
  await send(p,"Outline a trip for sailors aged 65");
  await send(p,"Write part one");
  await btn(p,"Accept").click();
  await send(p,"Write part two per our plan");
  expect(calls[2].history[0]).toMatchObject({prompt:"Outline a trip for sailors aged 65",reply:"Part one: tide. Part two: sail."});
  expect(JSON.stringify(calls[2])).not.toContain("Other private writing");
});

test("undo refreshes the original scope and marks previous acceptance undone",async({page:p})=>{
  const calls=await setup(p,"The teh town.",[edit("The town.")]);
  await attach(p);
  await send(p,"Rewrite");
  await btn(p,"Accept").click();
  await expect(editor(p)).toBeFocused();
  await p.keyboard.press("Control+z");
  await expect(p.locator(".suggestion-label")).toHaveText("Undone");
  await send(p,"Try again");
  expect(calls[1]).not.toHaveProperty("currentDocument");
  expect(calls[1].editable).toEqual(["The teh town."]);
  expect(calls[1].history[0]).toMatchObject({outcome:"Undone",decisions:[]});
});

test("an outline stays in chat without inserting the answer or follow-up question",async({page:p})=>{
  const calls=await setup(p,"Start.",[answer("1. **Arrival**\n2. The coffee\n\nWhat did you order?")]);
  await btn(p,"AI assistant").click();
  await send(p,"Outline my café story");
  await expect(p.locator(".assistant-prose li")).toHaveCount(2);
  await expect(p.locator(".assistant-prose strong")).toHaveText("Arrival");
  await expect(btn(p,"Insert at cursor")).toHaveCount(0);
  await expect(p.locator(".review-bar")).toHaveCount(0);
  await expect(editor(p)).toHaveText("Start.");
  await expect(message(p)).toHaveValue("");
  expect(calls[0].currentDocument).toBeUndefined();
});

test("cursor actions cannot split inline code",async({page:p})=>{
  const calls=await setup(p,"Use `MAX_VALUE` ",[]);
  await expect(editor(p).locator("code")).toHaveText("MAX_VALUE");
  for(let i=0;i<4;i++) await p.keyboard.press("ArrowLeft");
  await btn(p,"AI assistant").click();
  await btn(p,"Continue writing at cursor").click();
  await expect(p.locator(".desk-chat [role=alert]")).toContainText("outside inline code");
  expect(calls).toHaveLength(0);
});

for(const width of [820,900]) test("tablet controls work at "+width+"px",async({page:p})=>{
  await p.setViewportSize({width,height:740});
  await setup(p,"We saw teh dog.",[proofread("I saw the dog.")]);
  await attach(p);
  await send(p,"Proofread");
  await btn(p,"Refine").click();
  await btn(p,"Back to review").click();
  await expect(btn(p,"Show original")).toBeFocused();
  await btn(p,"Accept all").click({timeout:3000});
  await expect(editor(p)).toHaveText("I saw the dog.");
});

test("copy keeps unchanged formatted runs and includes review notes",async({page:p})=>{
  await p.context().grantPermissions(["clipboard-read","clipboard-write"]);
  await setup(p,"His ",[{...edit("Her "),explanation:"Use the correct pronoun."},
    {kind:"review",text:"Good.",notes:[{id:1,quote:"cat",comment:"Name her."}]}]);
  await p.keyboard.press("Control+b");
  await p.keyboard.type("cat");
  await p.keyboard.press("Control+b");
  await p.keyboard.type(" hid.");
  await attach(p);
  await send(p,"Explain and fix");
  await expect(p.locator(".reply")).toContainText("Use the correct pronoun.");
  await btn(p,"Copy response").click();
  await expect.poll(()=>p.evaluate(()=>navigator.clipboard.readText())).toBe("Her cat hid.");
  await btn(p,"Discard").click();
  await send(p,"Review");
  await btn(p,"Copy response").last().click();
  await expect.poll(()=>p.evaluate(()=>navigator.clipboard.readText())).toContain("“cat” — Name her.");
});

test("a long reply opens at the start and renders safe emphasis",async({page:p})=>{
  await setup(p,"Text",[answer("**First point**\n\n"+"A few words. ".repeat(800))]);
  await btn(p,"AI assistant").click();
  await send(p,"Tell me more");
  await expect(p.locator(".assistant-prose strong")).toBeInViewport();
  await p.setViewportSize({width:360,height:280});
  await attachToChat(p,"Attach document");
  await expect.poll(()=>p.locator(".chat-thread").evaluate(el=>el.clientHeight)).toBeGreaterThan(45);
});

test("oversized multilingual contexts are stopped before the network",async({page:p})=>{
  const calls=await setup(p,"",[]);
  await p.keyboard.insertText("写".repeat(34000));
  await attach(p);
  await message(p).fill("Review");
  await message(p).press("Enter");
  await expect(p.locator(".desk-chat [role=alert]")).toContainText("Nothing was sent");
  await expect(message(p)).toHaveValue("Review");
  expect(calls).toHaveLength(0);
});

test("a draft made with a removed reference reopens locally until explicitly shared",async({page:p})=>{
  const calls=await setup(p,"Private source",[{kind:"draft",text:"Text from reference."}]);
  await btn(p,"Create document").click();
  await expect(editor(p)).toHaveText("");
  await btn(p,"AI assistant").click();
  await attachToChat(p,"Reference another document");
  await btn(p,"Private source").click();
  await send(p,"Draft from reference");
  await btn(p,"Discard").click();
  await p.getByTitle("Remove reference").click();
  await btn(p,"Review again").click();
  await expect(btn(p,"Shorter")).toHaveCount(0);
  await btn(p,"Use saved suggestion").click();
  await send(p,"Explain your suggestion");
  expect(calls[1].refining.draft).toBe("Text from reference.");
  expect(calls[1].history).toEqual([]);
  expect(JSON.stringify(calls[1])).not.toContain("Private source");
});

for(const kind of ["draft","reference"] as const) test("undo keeps derived "+kind+" out of detached history",async({page:p})=>{
  const calls=await setup(p,"Hidden value ORANGE",[{kind:"draft",text:"The value is ORANGE."}]);
  if(kind==="reference") {
    await btn(p,"Create document").click();
    await expect(editor(p)).toHaveText("");
    await btn(p,"AI assistant").click();
    await attachToChat(p,"Reference another document");
    await btn(p,"Hidden value ORANGE").click();
  } else await attach(p);
  await send(p,"Write the draft");
  await btn(p,"Accept").click();
  await expect(editor(p)).toBeFocused();
  await p.keyboard.press("Control+z");
  await expect(p.locator(".suggestion-label").last()).toHaveText("Undone");
  if(kind==="reference") await p.getByTitle("Remove reference").click();
  await expect(p.locator(".attached-paper")).toHaveCount(0);
  await send(p,"New topic");
  expect(calls[1].history).toEqual([]);
  expect(JSON.stringify(calls[1])).not.toContain("ORANGE");
});

test("discarding a legacy local replay never moves a private draft into general history",async({page:p})=>{
  const calls=await setup(p,"Hidden value ORANGE",[{kind:"draft",text:"The value is ORANGE."}]);
  await attach(p);
  await send(p,"Use the source");
  await btn(p,"Discard").click();
  await p.getByTitle("Remove context").click();
  await btn(p,"Close assistant").click();
  // Simulate a client that reassigned a derived draft to general chat on undo.
  await p.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{
      const req=indexedDB.open("wavmo-editor");
      req.onsuccess=()=>resolve(req.result);
    });
    const tx=db.transaction("kv","readwrite");
    const store=tx.objectStore("kv");
    const req=store.get("chat");
    req.onsuccess=()=>{
      const chat=req.result;
      chat.turns[0].outcome="Undone";
      chat.turns[0].scope=JSON.stringify(["chat",null]);
      store.put(chat,"chat");
    };
    await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});
    db.close();
  });
  await btn(p,"AI assistant").click();
  await send(p,"Unrelated");
  expect(calls[1].history).toEqual([]);
  await btn(p,"Review again").click();
  await expect(p.locator(".desk-chat")).toContainText("Local preview only");
  await btn(p,"Discard").click();
  await send(p,"Another question");
  expect(calls[2].history.map((t:{prompt:string})=>t.prompt)).toEqual(["Unrelated"]);
  expect(JSON.stringify(calls[2])).not.toContain("ORANGE");
});

test("a draft limit is checked locally and follows the next refinement",async({page:p})=>{
  const calls=await setup(p,"",[{kind:"draft",text:"One two three four."},{kind:"draft",text:"One two."}]);
  await btn(p,"AI assistant").click();
  await send(p,"Write a draft in under 4 words. Don't invent details.");
  await expect(p.locator(".review-notice")).toContainText("4 words · 1 over your limit.");
  await expect(p.locator(".review-notice")).toContainText("Check factual details");
  await btn(p,"Shorter").click();
  await expect(p.locator(".review-notice")).not.toContainText("over your limit");
  await expect(p.locator(".review-notice")).toContainText("Check factual details");
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("One two.");
  await expect(p.locator(".review-notice")).toHaveCount(0);
  expect(calls).toHaveLength(2);
});

for(const width of [375,1280]) test(`a selection appears once, then collapses for follow-ups at ${width}px`,async({page:p})=>{
  await p.setViewportSize({width,height:760});
  const calls=await setup(p,"",[]);
  await btn(p,"AI assistant").click();
  const chat=p.locator(".desk-chat");
  await expect(chat).not.toContainText("Current document");
  await btn(p,"Attach").click();
  const menu=p.getByRole("menu",{name:"Attach"});
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem",{name:"Attach document"})).toHaveCount(0);
  await p.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await btn(p,"Close assistant").click();
  await editor(p).click();
  await p.keyboard.type("A single passage.");
  await p.keyboard.press("Shift+Home");
  await btn(p,"Ask about selection").click();
  const quote=chat.locator("blockquote");
  const label=chat.locator("summary");
  await expect(quote).toBeVisible();
  await expect(quote).toHaveText("A single passage.");
  await expect(chat.getByText("Selected text",{exact:true})).toHaveCount(1);
  await send(p,"What does this mean?");
  await expect(quote).toBeHidden();
  await expect(label).toContainText("Selected text");
  await label.click();
  await expect(quote).toBeVisible();
  await send(p,"Any other thoughts?");
  await expect(quote).toBeHidden();
  await expect(chat.locator(".question")).toHaveText(["What does this mean?","Any other thoughts?"]);
  await btn(p,"Remove context").click();
  await expect(message(p)).toBeFocused();
  await expect(quote).toHaveCount(0);
  await send(p,"A new question");
  expect(calls.map(c=>c.editable[0])).toEqual(["A single passage.","A single passage.",undefined]);
});

test("changing starters keeps only the chosen request and the writer's topic",async({page:p})=>{
  const calls=await setup(p,"",[answer("1. The promise of AI\n2. The cost of AI")]);
  await btn(p,"AI assistant").click();
  await btn(p,"Write a first draft").click();
  await btn(p,"Talk through an idea").click();
  await btn(p,"Sketch an outline").click();
  await expect(p.getByTitle("Send message")).toBeDisabled();
  await message(p).press("Enter");
  await expect(message(p)).toHaveValue("");
  await p.keyboard.type("AI");
  await btn(p,"Write a first draft").click();
  await expect(message(p)).toHaveValue("AI");
  await btn(p,"Sketch an outline").click();
  await btn(p,"Sketch an outline").click();
  await message(p).press("Enter");
  await expect(p.locator(".reply")).toContainText("The promise of AI");
  expect(calls.map(c=>c.userPrompt)).toEqual(["Help me outline a piece about AI"]);
  await expect(p.locator(".review-bar")).toHaveCount(0);
  await expect(editor(p)).toHaveText("");
});

test("a blank first draft has a clean preview and no empty comparison",async({page:p})=>{
  await setup(p,"",[{kind:"draft",text:"Morning came slowly."}]);
  await btn(p,"AI assistant").click();
  await send(p,"Write a first draft about morning.");
  await expect(p.locator(".review-bar")).toBeFocused();
  await expect(p.locator(".review-modes")).toHaveCount(0);
  await expect(p.locator(".starter-slot")).toBeHidden();
  await expect(p.locator(".ai-clean")).toHaveText("Morning came slowly.");
  await expect(p.locator(".reply")).toContainText("3 words");
  await p.keyboard.press("Escape");
  await expect(editor(p)).toHaveText("");
  await btn(p,"Review again").click();
  await expect(p.locator(".review-bar")).toBeFocused();
  await p.keyboard.press("Control+Enter");
  await expect(editor(p)).toHaveText("Morning came slowly.");
  await p.keyboard.press("Control+z");
  await expect(editor(p)).toHaveText("");
});

test("draft preview and accepted blocks have the same structure and marks",async({page:p})=>{
  const text="# Saturday\n\nA **quiet** café.\n\n1. Order *tea*\n2. Sit down\n\n- One\n- Two";
  const explanation="The draft opens at the café and groups the details into lists.";
  await setup(p,"",[{kind:"draft",text,explanation}]);
  await btn(p,"AI assistant").click();
  await send(p,"Write a structured café story");
  await expect(p.locator(".reply")).toContainText(explanation);
  for(const root of [editor(p).locator(".ai-draft"),editor(p)]) {
    await expect(root.locator("h1")).toHaveText("Saturday");
    await expect(root.locator("strong")).toHaveText("quiet");
    await expect(root.locator("ol li")).toHaveText(["Order tea","Sit down"]);
    await expect(root.locator("em")).toHaveText("tea");
    await expect(root.locator("ul li")).toHaveText(["One","Two"]);
    await expect(root).not.toContainText(explanation);
    if(await p.locator(".review-bar").count()) await btn(p,"Accept").click();
  }
  await expect.poll(()=>editor(p).evaluate(el=>{
    const last=el.querySelector("ul li:last-child");
    return last?.contains(window.getSelection()?.anchorNode??null);
  })).toBe(true);
  await p.keyboard.press("Control+z");
  await expect(editor(p)).toHaveText("");
});

test("a document shortcut runs once without filling the composer or leaking the explanation",async({page:p})=>{
  const calls=await setup(p,"We was late.",[{...proofread("We were late."),explanation:"Fixed the verb to agree with we."}]);
  await btn(p,"AI assistant").click();
  await btn(p,"Proofread").click();
  await expect(p.locator(".suggestion-summary")).toHaveText("Fixed the verb to agree with we.");
  await expect(message(p)).toHaveValue("");
  await expect(editor(p).locator(".ai-removed")).toHaveText("was");
  await expect(editor(p).locator(".ai-added")).toHaveText("were");
  await btn(p,"Show original").click();
  await expect(editor(p)).toHaveText("We was late.");
  await btn(p,"Show suggestion").click();
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("We were late.");
  expect(calls).toHaveLength(1);
});

test("editing an accepted draft releases the automatic attachment",async({page:p})=>{
  const calls=await setup(p,"",[{kind:"draft",text:"Today was fine."},edit("Today was sunny."),answer("Hello.")]);
  await btn(p,"AI assistant").click();
  await send(p,"Write a first draft about today.");
  await btn(p,"Accept").click();
  await send(p,"Rewrite the last sentence");
  await btn(p,"Accept").click();
  await expect(p.locator(".attached-paper")).toContainText("Draft");
  await p.keyboard.insertText(" Very fine.");
  await expect(p.locator(".attached-paper")).toHaveCount(0);
  await send(p,"New topic");
  expect(calls[2].currentDocument).toBeUndefined();
  expect(calls[2].history).toEqual([]);
});

test("retrying a shortcut keeps the chat label and the writer's unsent message",async({page:p})=>{
  const calls=await setup(p,"We was late.",[proofread("We were late."),proofread("We were late.")]);
  await btn(p,"AI assistant").click();
  await message(p).fill("My next question");
  await btn(p,"Proofread").click();
  await btn(p,"Try again").click();
  await expect(p.locator(".question")).toHaveText(["Proofread","Proofread"]);
  await expect(message(p)).toHaveValue("My next question");
  expect(calls[1].userPrompt).toBe(calls[0].userPrompt);
  expect(calls[1].regenerate).toBe(true);
});

test("two-digit changes fit in one row on a small phone",async({page:p})=>{
  await p.setViewportSize({width:320,height:670});
  const text="A teh word. ".repeat(12).trim();
  await setup(p,text,[proofread(text.replaceAll("teh","the"))]);
  await btn(p,"AI assistant").click();
  await btn(p,"Proofread").click();
  await btn(p,"Review individual changes").click();
  await btn(p,"Previous change").click();
  await expect(p.locator(".review-nav")).toContainText("12 / 12");
  await btn(p,"Review individual changes").click();
  const buttons=p.locator(".review-bar button:visible");
  const rows=await buttons.evaluateAll(items=>items.map(el=>Math.round(el.getBoundingClientRect().top)));
  expect(new Set(rows).size).toBe(1);
  await btn(p,"Accept all").click();
  await expect(editor(p)).toHaveText(text.replaceAll("teh","the"));
});

test("a moved word groups just its own phrase and keeps other corrections separate",async({page:p})=>{
  await setup(p,"Morning. Me and Jo went home, but she didnt call.",[proofread("Morning. Jo and I went home, but she didn't call.")]);
  await attach(p);
  await send(p,"Proofread");
  await expect(p.locator(".review-nav")).toContainText("1 / 2");
  await expect(p.locator(".ai-added")).toHaveText(["Jo and I","didn't"]);
  await btn(p,"Reject change").click();
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("Morning. Me and Jo went home, but she didn't call.");
});

test("a question about my memo offers the right context before making a call",async({page:p})=>{
  const calls=await setup(p,"The memo is here.",[answer("Add an example.")]);
  await btn(p,"AI assistant").click();
  await message(p).fill("What's the weakest part of my memo?");
  await message(p).press("Enter");
  await expect(btn(p,"Send with document")).toBeVisible();
  expect(calls).toHaveLength(0);
  await btn(p,"Send with document").click();
  await expect(p.locator(".reply")).toContainText("Add an example.");
  expect(calls[0].editable).toEqual(["The memo is here."]);
  await btn(p,"Remove context").click();
  await message(p).fill("Review my memo");
  await message(p).press("Enter");
  await expect(btn(p,"Send without text")).toHaveCount(0);
  await expect(p.locator(".reply")).toHaveCount(2);
  expect(calls[1].currentDocument).toBeUndefined();
  expect(calls[1].history).toEqual([]);
});

test("an attached document stays current through typing, undo and redo",async({page:p})=>{
  const calls=await setup(p,"Intro.",[answer("Hi."),answer("OK."),answer("OK."),answer("OK.")]);
  await attach(p);
  await send(p,"Read the draft.");
  await editor(p).focus();
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText(" New.");
  await send(p,"How about now?");
  await editor(p).focus();
  await p.keyboard.press("Control+z");
  await send(p,"And now?");
  await editor(p).focus();
  await p.keyboard.press("Control+Shift+z");
  await send(p,"And now?");
  expect(calls.map(c=>c.editable[0])).toEqual(["Intro.","Intro. New.","Intro.","Intro. New."]);
  expect(calls[3].editable).toEqual(["Intro. New."]);
  expect(calls[3].history).toHaveLength(3);
});

test("clicking an edit targets that change and undo restores a rejection",async({page:p})=>{
  await setup(p,"One cat, two dogs, three fish.",[edit("One bird, two ducks, three lions.")]);
  await attach(p);
  await send(p,"Rewrite");
  await editor(p).getByText("lions",{exact:true}).click();
  await expect(p.locator(".review-nav")).toContainText("3 / 3");
  await btn(p,"Reject change").click();
  await expect(editor(p).locator(".ai-added")).toHaveText(["bird","ducks"]);
  await expect(editor(p)).toContainText("three fish.");
  await p.keyboard.press("Control+z");
  await expect(p.locator(".ai-current")).toHaveText("lions");
  await btn(p,"Show original").click();
  await p.locator(".ai-original").nth(1).click();
  await expect(p.locator(".review-nav")).toContainText("2 / 3");
  await btn(p,"Reject change").click();
  await btn(p,"Accept all").click();
  await expect(editor(p)).toHaveText("One bird, two dogs, three lions.");
});

test("choosing an alternative previews a replacement only in the selected sentence",async({page:p})=>{
  const options=["We will check.","We will confirm the details.","We will ask."];
  const calls=await setup(p,"Opening.",[{...answer("Three alternatives"),options},answer("Yes, the subject is clear.")]);
  await p.keyboard.press("Enter");
  await p.keyboard.type("The council must check.");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Yours, June.");
  await p.keyboard.press("ArrowUp");
  await p.keyboard.press("Home");
  await p.keyboard.press("Shift+End");
  await btn(p,"AI assistant").click();
  await send(p,"Give me three options");
  expect(calls[0].selection).toBe(true);
  await expect(p.locator(".review-bar")).toHaveCount(0);
  await btn(p,"Use option 2").click();
  await expect(p.locator(".ai-removed").first()).toBeVisible();
  await send(p,"Hmm, is it clear?");
  await expect(p.locator(".reply").last()).toContainText("Yes, the subject");
  await p.locator(".review-actions button").last().click();
  await expect(editor(p).locator("p")).toHaveText(["Opening.",options[1],"Yours, June."]);
  expect(JSON.stringify(calls)).not.toContain("Yours");
  expect(calls).toHaveLength(2);
});

test("a pinned passage follows edits above it, without sharing its surroundings",async({page:p})=>{
  const calls=await setup(p,"Private.",[answer("Good.")]);
  await p.keyboard.press("Enter");
  await p.keyboard.type("Public.");
  await p.keyboard.press("Shift+Home");
  await btn(p,"AI assistant").click();
  await expect(p.locator(".attached-paper")).toContainText("Public.");
  await editor(p).locator("p").first().click();
  await p.keyboard.press("End");
  await p.keyboard.insertText(" Secret.");
  await expect(editor(p).locator("p")).toHaveText(["Private. Secret.","Public."]);
  await send(p,"How does it read?");
  expect(calls[0].targets).toEqual([{type:"paragraph",content:[0]}]);
  expect(calls[0].editable).toEqual(["Public."]);
  expect(JSON.stringify(calls)).not.toContain("Private");
  expect(JSON.stringify(calls)).not.toContain("Secret");
});

test("individual acceptance can be undone while reviewing and redo updates chat",async({page:p})=>{
  await setup(p,"We was late. I didnt run.",[proofread("We were late. I didn't run.")]);
  await attach(p);
  await send(p,"Proofread");
  await expect(btn(p,"More natural")).toHaveCount(0);
  await btn(p,"Apply change").click();
  await btn(p,"Undo decision").click();
  await expect(p.locator(".ai-removed")).toHaveText(["was","didnt"]);
  await btn(p,"Accept all").click();
  await expect(editor(p)).toHaveText("We were late. I didn't run.");
  await p.locator(".replace-notice").getByRole("button",{name:"Undo"}).click();
  await expect(p.locator(".suggestion-label")).toHaveText("Undone");
  await expect(editor(p)).toHaveText("We was late. I didnt run.");
  await p.keyboard.press("Control+Shift+z");
  await expect(editor(p)).toHaveText("We were late. I didn't run.");
  await expect(p.locator(".suggestion-label")).toHaveText("Accepted");
});

test("phone makes removed words visible and separates bulk from individual decisions",async({page:p})=>{
  await p.setViewportSize({width:390,height:844});
  await setup(p,"It was raining in the whole city, I knew nobody.",[proofread("It was raining, I knew no one.")]);
  await attach(p);
  await send(p,"Proofread");
  const removal=p.locator(".ai-removed").first();
  await expect(removal).toContainText("whole city");
  await expect(removal).toHaveCSS("text-decoration-line","line-through");
  await expect(btn(p,"Discard all")).toHaveText("Discard all");
  await expect(btn(p,"Accept all")).toHaveText("Accept all");
  await expect(btn(p,"Apply change")).toHaveCount(0);
  await removal.click();
  await expect(btn(p,"Reject change")).toBeVisible();
  await btn(p,"Reject change").click();
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("It was raining in the whole city, I knew no one.");
  await expect(p.locator(".replace-notice")).toContainText("Undo");
});

test("a first message asks once even when phrased casually, including after a failed send",async({page:p})=>{
  const calls=await setup(p,"Private words.",[answer("Sure.")]);
  await btn(p,"AI assistant").click();
  await message(p).fill("Does my notice sound defensive?");
  await message(p).press("Enter");
  await expect(btn(p,"Send without text")).toBeVisible();
  expect(calls).toHaveLength(0);
  await p.route("**/api/chat",r=>r.abort(),{times:1});
  await btn(p,"Send without text").click();
  await expect(p.locator(".desk-chat [role=alert]")).toBeVisible();
  await message(p).press("Enter");
  await expect(p.locator(".reply")).toHaveText("Sure.");
  await message(p).fill("Make it friendlier");
  await message(p).press("Enter");
  await expect(p.locator(".reply")).toHaveCount(2);
  expect(calls).toHaveLength(2);
  expect(JSON.stringify(calls)).not.toContain("Private words");
});

test("a bold phrase stays bold across alternative wordings and undo",async({page:p})=>{
  const options=[["Our ","shop"," opens today."],["Visit the ","bakery"," today."]];
  const calls=await setup(p,"A ",[{...answer("Two options"),options}]);
  await p.keyboard.press("Control+b");
  await p.keyboard.type("local shop");
  await p.keyboard.press("Control+b");
  await p.keyboard.type(" is now open.");
  await p.keyboard.press("Shift+Home");
  await btn(p,"AI assistant").click();
  await send(p,"Try a couple of versions that are easier to skim");
  await btn(p,"Use option 2").click();
  await btn(p,"Accept all").click();
  await expect(editor(p)).toHaveText("Visit the bakery today.");
  await expect(editor(p).locator("strong")).toHaveText("bakery");
  await expect(p.locator(".answer-options > div").last()).toContainText("Chosen");
  await p.keyboard.press("Control+z");
  await expect(editor(p).locator("strong")).toHaveText("local shop");
  expect(calls).toHaveLength(1);
});

test("overlapping phrase moves cannot be accepted as two broken fragments",async({page:p})=>{
  await setup(p,"The shop in the whole city had teh best pie.",[proofread("The shop, had the best pie.")]);
  await attach(p);
  await send(p,"Proofread");
  await expect(p.locator(".ai-removed")).toHaveText(" in the whole city had teh ");
  await btn(p,"Accept").click();
  await expect(editor(p)).toHaveText("The shop, had the best pie.");
});

test("a word repeated in a different sentence does not merge independent corrections",async({page:p})=>{
  await setup(p,"It was raining in the whole city, I knew nobody. We saw teh city.",[
    proofread("It was raining, I knew no one. We saw the city.")
  ]);
  await attach(p);
  await send(p,"Proofread");
  await expect(p.locator(".review-nav")).toContainText("1 / 3");
  await p.locator(".ai-added").last().click();
  await btn(p,"Reject change").click();
  await btn(p,"Undo decision").click();
  await btn(p,"Accept all").click();
  await expect(editor(p)).toHaveText("It was raining, I knew no one. We saw the city.");
});
