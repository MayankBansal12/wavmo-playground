import {attach as attachToChat} from "./attach";
import { expect, test, type Page } from "@playwright/test";

const button = (p:Page,name:string) => p.getByRole("button",{name,exact:true});
const item = (p:Page,name:string) => p.getByRole("menuitem",{name,exact:true});
const write = (p:Page) => p.locator(".prose");
const library = async (p:Page) => {
  await button(p,"All documents").click();
  await expect(p.getByLabel("Search documents")).toBeVisible();
};
const create = async (p:Page) => {
  await button(p,"Create document").click();
  await expect(write(p)).toHaveText("");
  await expect(write(p)).toBeFocused();
};

test("new documents, switching without a save delay and recovery stay separate",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("Night crossing");
  await create(p);
  await p.keyboard.type("Daybreak");
  await button(p,"Wavmo").click();
  await item(p,"Load the sample").click();
  await button(p,"Load sample").click();
  await library(p);
  await button(p,"Open Night crossing").click();
  await expect(write(p)).toHaveText("Night crossing");
  await button(p,"Wavmo").click();
  await item(p,"Version history").click();
  await expect(p.locator("dialog nav p")).toContainText("Copies appear");
  await p.keyboard.press("Escape");
  await p.keyboard.type("!");
  await library(p);
  await button(p,"Open Welcome to Wavmo").click();
  await expect(write(p)).toContainText("Welcome to Wavmo");
  await button(p,"Wavmo").click();
  await item(p,"Version history").click();
  await p.getByRole("button",{name:/Before replacement/}).click();
  await button(p,"Restore this version").click();
  await expect(write(p)).toHaveText("Daybreak");
  await p.reload();
  await expect(write(p)).toHaveText("Daybreak");
  await library(p);
  await button(p,"Open Night crossing!").click();
  await expect(write(p)).toHaveText("Night crossing!");
});

test("organize, duplicate, find and archive a document without losing it",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("Original manuscript");
  await button(p,"Rename document").click();
  await p.getByLabel("Document name").fill("Field work");
  await p.keyboard.press("Enter");
  await library(p);
  const action = async (label:string) => {
    await button(p,"Options for Field work").click();
    await item(p,label).click();
  };
  await action("Star");
  await button(p,"Starred").click();
  await action("Move to folder");
  await p.getByLabel("Folder name").fill("Research notes");
  await p.keyboard.press("Enter");
  await button(p,"All").click();
  await p.locator(".folder-row button").click();
  await expect(p.locator(".shelf-title")).toContainText("Research notes");
  await action("Duplicate");
  await expect(write(p)).toHaveText("Original manuscript");
  await expect(p.locator(".doc-name")).toHaveText("Field work · Copy");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type(" v2");
  await expect(write(p)).toHaveText("Original manuscript v2");
  await library(p);
  await button(p,"List view").click();
  await action("Archive");
  await expect(button(p,"Open Field work")).toHaveCount(0);
  await button(p,"Archive").click();
  await action("Restore");
  await button(p,"All").click();
  await p.getByLabel("Search documents").fill("v2");
  await expect(p.locator(".file-card")).toHaveCount(1);
  await p.keyboard.press("Escape");
  await button(p,"Open Field work").click();
  await expect(write(p)).toHaveText("Original manuscript");
});

test("chat shares only explicitly attached text and keeps the writer in control",async ({page:p})=>{
  const calls:Record<string,string>[]=[];
  await p.route("**/api/chat", async route=>{
    calls.push(route.request().postDataJSON());
    await route.fulfill({json:{kind:"answer",text:"A different sentence."}});
  });
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("Private notes. Review this.");
  await p.keyboard.press("Shift+Control+ArrowLeft");
  const passage = await p.evaluate(()=>getSelection()!.toString());
  expect(passage).toBeTruthy();
  await button(p,"AI assistant").click();
  const input = p.getByRole("textbox",{name:"Message"});
  await expect(input).toBeFocused();
  await input.fill("Does it read well?");
  await expect(p.locator(".chat-compose blockquote")).toHaveText(passage);
  await button(p,"Send message").click();
  await expect(p.locator(".reply")).toHaveText("A different sentence.");
  expect(calls[0].editable).toEqual([passage]);
  await expect(write(p)).toHaveText("Private notes. Review this.");
  await input.fill("One more thought");
  await button(p,"Close assistant").click();
  await create(p);
  await button(p,"AI assistant").click();
  await expect(input).toHaveValue("");
  await expect(p.locator(".chat-turn")).toHaveCount(0);
  await input.fill("Hello");
  await input.press("Enter");
  await expect(p.locator(".reply")).toBeVisible();
  expect(calls[1].currentDocument).toBeUndefined();
  expect(calls[0].sessionId).not.toBe(calls[1].sessionId);
  await library(p);
  await button(p,"Open Private notes. Review this.").click();
  await button(p,"AI assistant").click();
  await expect(input).toHaveValue("One more thought");
  await expect(p.locator(".reply")).toHaveText("A different sentence.");
});

test("phone can browse, create, dismiss chat, and recover an unsent prompt",async ({browser,baseURL})=>{
  const p=await browser.newPage({baseURL,hasTouch:true,isMobile:true,viewport:{width:360,height:650}});
  try {
    await p.route("**/api/chat",r=>r.fulfill({status:503}));
    await p.goto("/playground?start=blank");
    await expect(write(p)).toBeFocused();
    await p.keyboard.type("First entry");
    await button(p,"All documents").tap();
    await button(p,"New document").tap();
    await expect(write(p)).toHaveText("");
    await expect(write(p)).toBeFocused();
    await p.keyboard.type("Second entry");
    await button(p,"AI assistant").tap();
    const input=p.getByRole("textbox",{name:"Message"});
    await input.fill("A question");
    await p.setViewportSize({width:360,height:360});
    await expect(button(p,"Send message")).toBeInViewport({ratio:.99});
    await button(p,"Send message").tap();
    await button(p,"Send without text").tap();
    await expect(p.locator(".desk-chat").getByRole("alert")).toContainText("prompt");
    await p.keyboard.press("Escape");
    await expect(write(p)).toBeFocused();
    await expect(write(p)).toHaveText("Second entry");
    await p.reload();
    await button(p,"AI assistant").tap();
    await expect(input).toHaveValue("A question");
    await button(p,"Close assistant").tap();
    await button(p,"All documents").tap();
    await button(p,"Open First entry").tap();
    await expect(write(p)).toHaveText("First entry");
  } finally { await p.close(); }
});

test("the library owns one centered header and the editor separates file actions from assistance",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("Winter light");
  await expect(p.getByRole("tab",{name:"View"})).toHaveCount(0);
  await button(p,"Rename document").click();
  const title=p.getByLabel("Document name");
  await title.fill("Do not keep");
  await title.press("Escape");
  await expect(button(p,"Rename document")).toHaveText("Winter light");
  await button(p,"Rename document").click();
  await title.fill("Edition two");
  await write(p).click();
  await expect(button(p,"Rename document")).toHaveText("Edition two");
  await expect(p.locator(".topbar-side")).toBeVisible();
  expect((await button(p,"AI assistant").boundingBox())!.x).toBeGreaterThan(1000);
  await library(p);
  await expect(p.locator(".desk-rail")).toHaveCount(0);
  const bar=(await p.locator(".shelf-bar").boundingBox())!;
  expect(Math.abs(bar.x+bar.width/2-640)).toBeLessThan(2);
  await expect(button(p,"Open Edition two")).toBeVisible();
});

test("the assistant can find a repeated word locally and keep the exact passage attached",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("I sat by the the window.");
  await button(p,"AI assistant").click();
  await p.getByRole("button",{name:/Repeated word/}).click();
  await button(p,"Attach").click();
  await expect(p.getByRole("menuitem",{name:"Attach selection"})).toBeVisible();
  await p.keyboard.press("Escape");
  expect(await p.evaluate(()=>getSelection()?.toString())).toBe("the the");
  await p.route("**/api/chat",route=>route.fulfill({json:{kind:"answer",text:"No change needed."}}));
  await button(p,"Tighten this passage").click();
  await expect(p.locator(".reply")).toHaveText("No change needed.");
  await expect(p.locator(".chat-compose blockquote")).toHaveText("the the");
  await button(p,"Close assistant").click();
  await p.reload();
  await button(p,"AI assistant").click();
  await expect(p.locator(".chat-compose blockquote")).toHaveText("the the");
});

test("a drawing edit gets a single, restorable version including the original vectors",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await button(p,"Explore sample").click();
  const image=p.locator(".drawing-node img");
  const before=await image.getAttribute("src");
  await image.click();
  await button(p,"Pen").click();
  const paper=(await p.locator(".drawing-paper").boundingBox())!;
  for (const offset of [10,20]){
    await p.mouse.move(paper.x+offset,paper.y+12);
    await p.mouse.down();
    await p.mouse.move(paper.x+offset+35,paper.y+47,{steps:5});
    await p.mouse.up();
  }
  await button(p,"Back to writing").click();
  await expect(image).toBeVisible();
  await expect(image).not.toHaveAttribute("src",before!);
  await p.reload();
  await button(p,"Wavmo").click();
  await item(p,"Version history").click();
  const prior=p.getByRole("button",{name:/Before drawing edit/});
  await expect(prior).toHaveCount(1);
  await prior.click();
  await expect(p.frameLocator("dialog iframe").locator("img")).toBeVisible();
  await button(p,"Restore this version").click();
  await expect(image).toHaveAttribute("src",before!);
  await image.click();
  await expect(button(p,"Select")).toBeVisible();
});

test("LaTeX structures wrap a selection and survive reload while still editing",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("/math");
  await p.keyboard.press("Enter");
  const source=p.getByLabel("LaTeX source");
  await source.fill("xy");
  await source.selectText();
  await button(p,"Square root").click();
  await expect(source).toHaveValue("\\sqrt{xy}");
  await p.reload();
  await expect(p.locator(".math-render .sqrt")).toBeVisible();
});

test("interactive preview and reload preserve an in-progress HTML source",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("/html");
  await p.keyboard.press("Enter");
  const source=p.getByLabel("HTML source");
  await source.fill("<button onclick='this.textContent=42'>Test</button>");
  const preview=p.frameLocator(".html-node iframe").locator("button");
  await expect(preview).toHaveText("Test");
  await preview.click();
  await expect(preview).toHaveText("42");
  await expect(source).toBeVisible();
  await source.fill("<i>Last edit</i>");
  await p.reload();
  await expect(p.frameLocator(".html-node iframe").locator("i")).toHaveText("Last edit");
});

test("line spacing changes only selected paragraphs and survives reopening",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await button(p,"Explore sample").click();
  const first=p.locator(".prose > p").first();
  await first.dblclick();
  await p.getByTitle("Color, highlight and alignment").click();
  await p.getByTitle("Line spacing 2").click();
  await expect(first).toHaveCSS("line-height","36px");
  await expect(p.locator(".prose > p").nth(1)).not.toHaveCSS("line-height","36px");
  await p.reload();
  await expect(first).toHaveCSS("line-height","36px");
});

for (const touch of [false,true]) {
  test("title Enter preserves the selected manuscript on "+(touch?"touch":"desktop"),async ({browser,baseURL})=>{
    const p=await browser.newPage({baseURL,isMobile:touch,hasTouch:touch,viewport:{width:touch?375:1280,height:800}});
    try {
      await p.goto("/playground?start=blank");
      await expect(write(p)).toBeFocused();
      const sentence="A sentence that must survive.";
      await p.keyboard.type(sentence);
      await p.keyboard.press("Shift+Home");
      const selected=await p.evaluate(()=>getSelection()!.toString());
      expect(selected.length).toBeGreaterThan(0);
      const rename=button(p,"Rename document");
      if(touch) await rename.tap(); else await rename.click();
      await p.getByLabel("Document name").fill("Manuscript");
      await p.keyboard.press("Enter");
      await expect(rename).toHaveText("Manuscript");
      await expect(write(p)).toBeFocused();
      await expect(write(p)).toHaveText(sentence);
      expect(await p.evaluate(()=>getSelection()!.toString())).toBe(selected);
      await p.keyboard.press("ArrowLeft");
      await rename.click();
      await p.getByLabel("Document name").press("Enter");
      await expect(write(p).locator("p")).toHaveCount(1);
      await p.reload();
      await expect(write(p)).toHaveText(sentence);
    } finally {await p.close();}
  });
}

test("a dark document keeps its history and example in dark mode",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await button(p,"Page").click();
  await button(p,"Dark").click();
  await p.keyboard.press("Escape");
  await button(p,"Explore sample").click();
  await expect(p.locator(".html-node iframe")).toHaveCSS("filter",/invert/);
  await button(p,"Wavmo").click();
  await item(p,"Version history").click();
  await expect(p.frameLocator(".versions iframe").locator("body")).toHaveCSS("background-color","rgb(40, 43, 48)");
});

test("a deleted passage is recoverable even after reload",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  const cut="This paragraph should never get lost.";
  await p.keyboard.insertText("First line.");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText(cut);
  await p.keyboard.press("Shift+Home");
  await p.keyboard.press("Backspace");
  await expect(write(p)).not.toContainText(cut);
  await p.reload();
  await button(p,"Wavmo").click();
  await item(p,"Version history").click();
  await p.getByRole("button",{name:/Writing version/}).first().click();
  await button(p,"Restore this version").click();
  await expect(write(p)).toContainText(cut);
});

test("a passage can be attached directly, inspected and removed without sending",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("First thought. Second.");
  await p.keyboard.press("Control+Shift+ArrowLeft");
  const range=await p.evaluate(()=>getSelection()!.toString());
  await button(p,"Ask about selection").click();
  await expect(p.locator(".chat-compose blockquote")).toHaveText(range);
  await expect(p.locator(".bubble")).not.toBeVisible();
  await p.getByTitle("Remove context").click();
  await expect(p.locator(".chat-compose blockquote")).toHaveCount(0);
  await button(p,"Close assistant").click();
  await expect(write(p)).toHaveText("First thought. Second.");
});

test("Escape restores the file menu trigger after mouse and keyboard use",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  const file=button(p,"Wavmo");
  await file.focus();
  for (const key of ["click","Enter"]) {
    if(key==="click") await file.click();
    else await file.press("Enter");
    await expect(item(p,"Version history")).toBeVisible();
    await p.keyboard.press("Escape");
    await expect(item(p,"Version history")).toBeHidden();
    await expect(file).toBeFocused();
  }
});

test("the assistant shows one fixed passage until the writer switches it",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("August");
  await p.keyboard.press("Enter");
  await p.keyboard.type("September");
  await p.keyboard.press("Shift+Home");
  await button(p,"Ask about selection").click();
  const quote=p.locator(".attached-paper blockquote");
  await expect(quote).toHaveText("September");
  await expect(p.locator(".context-paper")).toHaveCount(0);
  await write(p).locator("p").first().dblclick();
  await p.getByRole("textbox",{name:"Message"}).fill("How does this sound?");
  await expect(quote).toHaveText("September");
  await button(p,"Use new selection").click();
  await expect(quote).toHaveText("August");
  await expect(p.getByRole("textbox",{name:"Message"})).toHaveValue("How does this sound?");
});

test("phone formatting keeps its assistant shortcut and long slash misses stay visible",async ({page:p})=>{
  await p.setViewportSize({width:375,height:750});
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("/unrecognizedcommandname");
  await expect(p.getByText("No matching blocks")).toBeInViewport({ratio:1});
  await p.keyboard.press("Escape");
  await p.keyboard.press("Shift+Home");
  await button(p,"Format").click();
  await button(p,"Ask about selection").click();
  await expect(p.locator(".attached-paper blockquote")).toHaveText("/unrecognizedcommandname");
});

test("a document that starts with a sketch has a real preview on the shelf",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await button(p,"Draw").click();
  const paper=p.locator(".drawing-paper");
  await expect(paper).toBeVisible();
  const box=(await paper.boundingBox())!;
  await p.mouse.move(box.x+60,box.y+65);
  await p.mouse.down();
  await p.mouse.move(box.x+145,box.y+120,{steps:8});
  await p.mouse.up();
  await button(p,"Back to writing").click();
  await expect(p.locator(".drawing-node img")).toBeVisible();
  const src=await p.locator(".drawing-node img").getAttribute("src");
  await library(p);
  await expect(p.locator(".diagram-preview img")).toHaveAttribute("src",src!);
  await button(p,"New document").click();
  await expect(write(p)).toBeFocused();
  await library(p);
  await expect(p.locator(".diagram-preview img")).toHaveAttribute("src",src!);
});

test("editing a formula never highlights the source tools as a passage",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await button(p,"Explore sample").click();
  await p.locator(".math-block").click();
  await expect(p.getByLabel("LaTeX source")).toBeFocused();
  expect(await p.evaluate(()=>CSS.highlights?.has("wavmo-passage"))).toBeFalsy();
});

test("library search highlights late text and opens from Enter or arrow keys",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("A day in December");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("Notes from the pier. ".repeat(30)+"Read the tide chart before sailing.");
  await create(p);
  await p.keyboard.type("January");
  for(const arrow of [true,false]){
    await library(p);
    await p.getByLabel("Search documents").fill("TIDE chart");
    await expect(p.locator(".match-line mark")).toHaveText("tide chart");
    if(arrow) {
      await p.keyboard.press("ArrowDown");
      await expect(button(p,"Open A day in December")).toBeFocused();
    }
    await p.keyboard.press("Enter");
    await expect(write(p)).toContainText("Read the tide chart");
    await expect(write(p)).toBeFocused();
  }
});

test("library hits scroll into view and Find protects diagram labels and formulae",async ({page:p})=>{
  await p.setViewportSize({width:980,height:565});
  await p.goto("/playground?start=blank");
  await button(p,"Explore sample").click();
  await expect(p.locator(".math-block")).toBeVisible();
  for(const label of ["Publish","golden ratio","varphi"]){
    await create(p);
    await library(p);
    await p.getByLabel("Search documents").fill(label);
    await expect(p.locator(".match-line mark").first()).toBeVisible();
    await p.keyboard.press("Enter");
    await expect(p.locator(".find-hit.current")).toBeInViewport({ratio:1});
    await p.keyboard.press("Control+f");
    await expect(p.getByLabel("Find text")).toHaveValue(label);
    await expect(p.locator(".find-hit.current")).toBeInViewport({ratio:1});
    if(label==="Publish") await expect(p.locator(".drawing-node img")).toHaveAttribute("src",/paint-order/);
    if(label!=="golden ratio") {
      await p.getByTitle("Show replacement").click();
      await expect(button(p,"Replace")).toBeDisabled();
      await expect(button(p,"Replace all")).toBeDisabled();
    }
    await p.keyboard.press("Escape");
  }
});

test("a drawing shortcut after deselection stays in the sketch",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await button(p,"Draw").click();
  const surface=p.locator(".drawing-paper");
  await expect(surface).toBeVisible();
  await button(p,"Rectangle").click();
  const box=(await surface.boundingBox())!;
  await p.mouse.move(box.x+45,box.y+55);
  await p.mouse.down();
  await p.mouse.move(box.x+170,box.y+122,{steps:8});
  await p.mouse.up();
  await p.keyboard.press("Escape");
  await p.keyboard.press("t");
  await expect(button(p,"Text")).toHaveAttribute("aria-pressed","true");
  await surface.click({position:{x:305,y:90}});
  await p.locator(".excalidraw-wysiwyg").fill("Stale key");
  await p.keyboard.press("Escape");
  await expect(p.locator(".excalidraw-wysiwyg")).toHaveCount(0);
  await expect(surface).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(p.locator(".drawing-node img")).toHaveAttribute("src",/Stale%20key/);
  await expect(write(p).locator("p").filter({hasText:"t"})).toHaveCount(0);
});

test("search renders equations and explains what Replace all protected",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await button(p,"Explore sample").click();
  await write(p).focus();
  await p.keyboard.press("Control+End");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Expected staleness is $p = 1 - e^{-t/T}$ and Publish is ready.");
  await library(p);
  await p.getByLabel("Search documents").fill("staleness");
  await expect(p.locator(".match-line .katex").last()).toBeVisible();
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await expect(write(p)).toBeFocused();
  await p.keyboard.press("Control+f");
  await p.getByLabel("Find text").fill("Publish");
  await p.getByTitle("Show replacement").click();
  await p.getByLabel("Replace with").fill("Send");
  await button(p,"Replace all").click();
  await expect(p.locator(".replace-feedback")).toContainText("1 drawing unchanged");
  await expect(p.locator(".drawing-node img")).toHaveAttribute("src",/Publish/);
  await expect(write(p)).toContainText("Send is ready");
  await p.getByTitle("Undo replacement").click();
  await expect(write(p)).toContainText("Publish is ready");
});

test("diagram search highlighting stays out of saved and exported drawings",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await button(p,"Explore sample").click();
  const image=p.locator(".drawing-node img");
  await expect(image).toBeVisible();
  const original=await image.getAttribute("src");
  await p.keyboard.press("Control+f");
  await p.getByLabel("Find text").fill("Publish");
  await expect(image).toHaveAttribute("src",/paint-order/);
  await button(p,"Wavmo").click();
  const download=p.waitForEvent("download");
  await item(p,"Download HTML").click();
  const {readFile}=await import("node:fs/promises");
  const html=await readFile(await (await download).path(),"utf8");
  expect(html).toContain(original);
  expect(html).not.toContain("paint-order%3D");
  await p.reload();
  await expect(image).toHaveAttribute("src",original!);
});

test("replacing a word protects capitalisation and leaves longer words alone by default",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  const original="Stale value. Expected staleness. STALE and stale.";
  await p.keyboard.type(original);
  await p.keyboard.press("Control+f");
  await p.getByLabel("Find text").fill("stale");
  await p.getByTitle("Show replacement").click();
  await p.getByLabel("Replace with").fill("fresh");
  await expect(p.locator(".replace-feedback")).toContainText("1 partial match excluded");
  await p.getByLabel("Replace with").fill("Stream");
  await expect(p.locator(".literal-case")).toHaveText("Every match → Stream");
  await p.getByLabel("Replace with").fill("fresh");
  await button(p,"Replace all").click();
  await expect(write(p)).toHaveText("Fresh value. Expected staleness. FRESH and fresh.");
  await expect(button(p,"Replace all")).toBeDisabled();
  await p.getByTitle("Undo replacement").click();
  await expect(write(p)).toHaveText(original);
  await p.getByRole("button",{name:/partial match excluded/}).click();
  await button(p,"Keep case").click();
  await button(p,"Replace all").click();
  await expect(write(p)).toHaveText("fresh value. Expected freshness. fresh and fresh.");
});

test("a narrow equation scrolls to the searched term",async ({page:p})=>{
  await p.setViewportSize({width:375,height:760});
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("/math");
  await p.keyboard.press("Enter");
  const source=p.getByLabel("LaTeX source");
  await source.fill("x + ".repeat(24)+"\\operatorname{Cov}(x,y)");
  await source.press("Enter");
  await expect(button(p,"Scroll equation left")).toBeHidden();
  await button(p,"Scroll equation right").click();
  await expect(button(p,"Scroll equation left")).toBeVisible();
  await expect(source).toBeHidden();
  await library(p);
  await expect(button(p,"Open Equation").locator(".paper-preview .katex")).toBeVisible();
  await p.getByLabel("Search documents").fill("Cov");
  await p.keyboard.press("Enter");
  const box=p.locator(".math-block .math-render");
  await expect(box).toBeInViewport();
  await expect.poll(()=>box.evaluate(el=>el.scrollLeft)).toBeGreaterThan(150);
  await p.keyboard.press("Control+f");
  await p.getByLabel("Find text").fill("x");
  await expect.poll(()=>box.evaluate(el=>el.scrollLeft)).toBe(0);
  await p.getByLabel("Find text").fill("Cov");
  await expect.poll(()=>box.evaluate(el=>el.scrollLeft)).toBeGreaterThan(150);
});

test("a technical passage keeps inline LaTeX when attached to the assistant", async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.type("Outside the selection.");
  await p.keyboard.press("Enter");
  const passage="Energy is $E=mc^2$ in this model.";
  await p.keyboard.type(passage);
  await expect(p.locator(".math-inline .katex")).toBeVisible();
  await p.keyboard.press("Home");
  await p.keyboard.press("Shift+End");
  await button(p,"Ask about selection").click();
  await expect(p.locator(".chat-compose blockquote .katex")).toBeVisible();
  await expect(p.locator(".attached-paper")).toContainText("6 words");
  const calls:string[]=[];
  await p.route("**/api/chat", async route=>{
    const {targets,editable}=route.request().postDataJSON();
    calls.push(targets[0].content.map((part:string|number)=>typeof part==="string"?part:editable[part]).join(""));
    await route.fulfill({json:{kind:"answer",text:"OK"}});
  });
  await p.getByLabel("Message").fill("Explain");
  await button(p,"Send message").click();
  await expect(p.locator(".reply")).toHaveText("OK");
  expect(calls).toEqual([passage]);
  await button(p,"Close assistant").click();
  await p.keyboard.press("Control+End");
  await p.keyboard.press("Enter");
  await p.keyboard.type("/math");
  await p.keyboard.press("Enter");
  const source=p.getByLabel("LaTeX source");
  await source.fill("\\sum_{i=1}^n x_i");
  await source.press("Enter");
  await library(p);
  await expect(p.locator(".paper-preview .katex")).toHaveCount(2);
  await expect(p.locator(".paper-preview")).not.toContainText("\\sum");
});

for (const phone of [true,false]) {
  test("closing the assistant continues after a technical passage on "+(phone?"phone":"desktop"),async({browser,baseURL})=>{
    const p=await browser.newPage({baseURL,hasTouch:phone,isMobile:phone,viewport:phone?{width:390,height:770}:{width:1220,height:780}});
    try {
      await p.goto("/playground?start=blank");
      await expect(write(p)).toBeFocused();
      await p.keyboard.type("An observation.");
      await p.keyboard.press("Enter");
      await p.keyboard.type("/math");
      await p.keyboard.press("Enter");
      const source=p.getByLabel("LaTeX source");
      await source.fill("a+b=c");
      await source.press("Enter");
      await p.keyboard.type("The result.");
      await expect(write(p).locator("p").last()).toHaveText("The result.");
      if(!phone) {
        await button(p,"Outline").click();
        await expect(p.locator(".word-count")).toHaveText("5 words");
        await button(p,"Outline").click();
      }
      for(const esc of [false,true]) {
        await p.keyboard.press("Control+a");
        await button(p,"AI assistant").click();
        await expect(p.locator(".attached-paper .katex")).toBeVisible();
        await expect(p.locator(".attached-paper")).toContainText("5 words");
        if(esc) await p.keyboard.press("Escape");
        else if(phone) await button(p,"Close assistant").tap();
        else await button(p,"Close assistant").click();
        await p.keyboard.type(esc?" Again.":" Continue.");
        await expect(write(p)).toContainText("An observation.");
        await expect(p.locator(".math-block .katex")).toBeVisible();
        await expect(write(p).locator("p").last()).toHaveText(esc?"The result. Continue. Again.":"The result. Continue.");
      }
    } finally {await p.close();}
  });
}

test("outline and assistant count compounds once and separate words at a dash",async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.insertText("cross-validation state-of-the-art well‑known. Before—after.");
  await button(p,"Outline").click();
  await expect(p.locator(".word-count")).toHaveText("5 words");
  await button(p,"AI assistant").click();
  await attachToChat(p,"Attach document");
  await expect(p.locator(".attached-paper summary")).toContainText("5 words");
});

test("opening the assistant holds a deep passage in view as lines wrap",async({page:p})=>{
  await p.setViewportSize({width:1280,height:800});
  await p.goto("/playground?start=blank");
  await expect(write(p)).toBeFocused();
  await p.keyboard.insertText(Array.from({length:70},(_,i)=>
    "Reading "+i+". "+"At noon the east-facing stone wall was still cool to the touch. ".repeat(4)).join("\n"));
  await button(p,"Outline").click();
  const line=write(p).locator("p").nth(52);
  await line.evaluate(el=>{
    const pane=el.closest(".write-pane")!;
    pane.scrollTop+=el.getBoundingClientRect().top-555;
    const selection=window.getSelection()!;
    selection.selectAllChildren(el);
  });
  const before=(await line.boundingBox())!.y;
  await button(p,"Ask about selection").click();
  await expect(p.getByLabel("Message")).toBeFocused();
  const after=(await line.boundingBox())!;
  expect(Math.abs(after.y-before)).toBeLessThan(48);
  expect(after.y+after.height).toBeLessThan(800);
});
