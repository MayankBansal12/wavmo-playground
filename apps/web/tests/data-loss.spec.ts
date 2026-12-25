import { expect, test, type Page } from "@playwright/test";
import type { JSONContent } from "@tiptap/core";
import drawing from "../src/editor/sample-drawing.json";

const prose = (p: Page) => p.locator(".prose");
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

async function seed(p: Page, blocks: JSONContent[]) {
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused();
  await p.evaluate(content => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("wavmo-editor");
    req.onsuccess = () => {
      const tx = req.result.transaction("kv", "readwrite");
      tx.objectStore("kv").put({ type: "doc", content }, "doc");
      tx.objectStore("kv").put("original", "revision");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      req.result.close();
    };
  }), blocks);
}

function stored(p: Page) {
  return p.evaluate(() => new Promise<JSONContent[]>((resolve, reject) => {
    const req = indexedDB.open("wavmo-editor");
    req.onsuccess = () => {
      const read = req.result.transaction("kv").objectStore("kv").get("doc");
      read.onsuccess = () => resolve(read.result?.content ?? []);
      read.onerror = () => reject(read.error);
      req.result.close();
    };
  }));
}

function failExport() {
  Object.defineProperty(SVGSVGElement.prototype, "outerHTML", {
    configurable: true,
    get() {
      delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).outerHTML;
      document.body.dataset.exportFailed = "true";
      throw new Error("SVG export failed");
    },
  });
}

test("a failed drawing preview keeps the saved text and vectors", async ({ page: p }) => {
  await seed(p, [paragraph("Manuscript"), { type: "drawing", attrs: { scene: drawing.scene, svg: "" } }]);
  await p.addInitScript(failExport);
  await p.reload();
  await expect(p.locator("body")).toHaveAttribute("data-export-failed", "true", { timeout: 15000 });
  await expect(prose(p)).toContainText("Manuscript");
  await prose(p).locator("p").first().click();
  await p.keyboard.press("End");
  await p.keyboard.type("!");
  await expect.poll(async () => (await stored(p))[0]?.content?.[0]?.text).toBe("Manuscript!");
  expect((await stored(p))[1].attrs?.scene.elements.length).toBe(drawing.scene.elements.length);
});

test("a failed document read blocks editing until retry succeeds", async ({ page: p }) => {
  await seed(p, [paragraph("Manuscript")]);
  await p.addInitScript(() => {
    if (sessionStorage.getItem("readFailed")) return;
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const req = get.call(this, key);
      if (key === "doc") {
        sessionStorage.setItem("readFailed", "true");
        IDBObjectStore.prototype.get = get;
        req.addEventListener("success", () => this.transaction.abort());
      }
      return req;
    };
  });
  await p.reload();
  const retry = button(p, "Retry");
  await expect(retry).toBeVisible();
  await expect(prose(p)).toHaveCount(0);
  await retry.click();
  await expect(prose(p)).toHaveText("Manuscript");
});

async function stroke(p: Page, offset: number) {
  const box = (await p.locator(".drawing-paper").boundingBox())!;
  await p.mouse.move(box.x + 32, box.y + offset);
  await p.mouse.down();
  await p.mouse.move(box.x + 165, box.y + offset + 30, { steps: 6 });
  await p.mouse.up();
}

async function closingDrawing(p: Page) {
  await seed(p, [paragraph("Notes"), { type: "drawing", attrs: drawing },
    { type: "mathBlock", attrs: { latex: "x" } }]);
  await p.reload();
  await p.locator(".drawing-node img").click();
  await button(p, "Pen").click();
  await p.evaluate(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function () {
      if (!this.src.startsWith("data:image/svg")) return decode.call(this);
      HTMLImageElement.prototype.decode = decode;
      document.body.dataset.decoding = "true";
      return new Promise<void>(resolve => window.addEventListener("resume-decode", () => resolve(), { once: true }));
    };
  });
  await stroke(p, 45);
  await button(p, "Back to writing").click();
  await expect(p.locator("body")).toHaveAttribute("data-decoding", "true");
}

test("a mark accepted during drawing close survives the final export", async ({ page: p }) => {
  await closingDrawing(p);
  await stroke(p, 105);
  await p.evaluate(() => window.dispatchEvent(new Event("resume-decode")));
  await expect(p.locator(".drawing-node img")).toBeVisible();
  await expect.poll(async () => (await stored(p))[1]?.attrs?.scene.elements.length)
    .toBe(drawing.scene.elements.length + 2);
});

test("drawing and unblurred formula share one pagehide checkpoint", async ({ page: p }) => {
  await closingDrawing(p);
  await p.locator(".math-render").click();
  await p.getByLabel("LaTeX source").fill("x+42");
  await p.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(async () => {
    const doc = await stored(p);
    return [doc.find(n => n.type === "drawing")?.attrs?.scene.elements.length,
      doc.find(n => n.type === "mathBlock")?.attrs?.latex];
  }).toEqual([drawing.scene.elements.length + 1, "x+42"]);
});

test("an image drop uses the pointer and preserves a distant selection", async ({ page: p }) => {
  await seed(p, [paragraph("Keep this"), paragraph("Middle"), paragraph("Drop here")]);
  await p.reload();
  const lines = prose(p).locator(":scope > p");
  await lines.first().dblclick({ position: { x: 14, y: 12 } });
  await expect.poll(() => p.evaluate(() => getSelection()?.toString().trim())).toBe("Keep");
  await lines.last().evaluate(async line => {
    const canvas = document.createElement("canvas");
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!)));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([blob], "drop.png", { type: "image/png" }));
    const r = line.getBoundingClientRect();
    line.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer,
      clientX: r.left + 1, clientY: r.top + r.height / 2 }));
  });
  await expect(p.locator(".photo-frame")).toBeVisible();
  await expect(lines.first()).toHaveText("Keep this");
  await expect(prose(p).locator(":scope > :nth-child(3) .photo-frame")).toBeVisible();
});

async function interruptWrite(p: Page, mode: "abort" | "hold-abort" | "hold-commit" = "abort") {
  await p.evaluate(mode => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (key === "revision") {
        IDBObjectStore.prototype.put = put;
        // Keep the real read/write transaction alive until the next edit arrives.
        document.body.dataset.saving = "true";
        const finish = () => {
          if (mode !== "abort" && !document.body.dataset.release) this.get("revision").onsuccess = finish;
          else if (mode !== "hold-commit") this.transaction.abort();
        };
        request.onsuccess = finish;
      }
      return request;
    };
  }, mode);
}

test("navigation retries a failed autosave against the committed revision", async ({ page: p }) => {
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused();
  await interruptWrite(p);
  await p.keyboard.insertText("Retry me");
  await expect(p.locator(".save-error")).toContainText("Couldn't save");
  await button(p, "Create document").click();
  await expect(prose(p)).toHaveText("");
  expect((await stored(p))[0].content?.[0].text).toBe("Retry me");
});

test("a newer pagehide edit survives an in-flight abort without a separate draft", async ({ page: p }) => {
  await seed(p, [paragraph("First")]);
  await p.reload();
  await expect(prose(p)).toBeFocused();
  await p.keyboard.press("End");
  await interruptWrite(p, "hold-abort");
  await p.keyboard.insertText(" edit");
  await expect(p.locator("body")).toHaveAttribute("data-saving", "true");
  await p.keyboard.insertText(" plus more");
  await p.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
    document.body.dataset.release = "true";
  });
  await expect.poll(async () => (await stored(p))[0]?.content?.[0]?.text).toBe("First edit plus more");
  await expect(p.locator(".conflict")).toHaveCount(0);
  await p.reload();
  await expect(prose(p)).toHaveText("First edit plus more");
});

test("a failed drawing export keeps the canvas editable for retry", async ({ page: p }) => {
  await seed(p, [paragraph("Notes"), { type: "drawing", attrs: drawing }]);
  await p.reload();
  await p.locator(".drawing-node img").click();
  await button(p, "Pen").click();
  await p.evaluate(failExport);
  await stroke(p, 45);
  await button(p, "Back to writing").click();
  await expect(p.locator(".save-error")).toContainText("save this drawing");
  await stroke(p, 105);
  await button(p, "Back to writing").click();
  await expect(p.locator(".drawing-node img")).toBeVisible();
  await expect.poll(async () => (await stored(p))[1]?.attrs?.scene.elements.length)
    .toBe(drawing.scene.elements.length + 2);
});

test("a retry after another tab commits still saves a separate draft", async ({ page: p, context }) => {
  await seed(p, [paragraph("First")]);
  await p.reload();
  await expect(prose(p)).toBeFocused();
  await interruptWrite(p);
  await p.keyboard.press("End");
  await p.keyboard.insertText(" draft");
  await expect(p.locator(".save-error")).toContainText("Couldn't save");
  const other = await context.newPage();
  await other.goto("/playground?start=blank");
  await expect(prose(other)).toBeFocused();
  await other.keyboard.press("End");
  await other.keyboard.insertText(" shared");
  await expect.poll(async () => (await stored(other))[0]?.content?.[0]?.text).toBe("First shared");
  await p.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(p.locator(".conflict")).toContainText("saved separately");
  await p.reload();
  await expect(prose(p)).toHaveText("First draft");
  expect((await stored(p))[0].content?.[0].text).toBe("First shared");
});

test("a second leave retries the write that blocked the first leave", async ({ page: p }) => {
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused();
  await interruptWrite(p);
  await p.keyboard.insertText("Don't leave me");
  await button(p, "Create document").click();
  await expect(p.locator(".save-error")).toContainText("Please try again");
  await expect(prose(p)).toHaveText("Don't leave me");
  await button(p, "Create document").click();
  await expect(prose(p)).toHaveText("");
  expect((await stored(p))[0].content?.[0].text).toBe("Don't leave me");
});

test("unreadable stored blocks never fall back to an editable blank page", async ({ page: p }) => {
  await seed(p, [paragraph("Keep this"), { type: "unknownBlock" }]);
  await p.reload();
  await expect(button(p, "Retry")).toBeVisible();
  await expect(prose(p)).toHaveCount(0);
  expect((await stored(p))[0].content?.[0].text).toBe("Keep this");
});

test("pagehide recovery recognizes an earlier write that committed during unload", async ({page: p, context}) => {
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused();
  await interruptWrite(p, "hold-commit");
  await p.keyboard.insertText("Earlier");
  await expect(p.locator("body")).toHaveAttribute("data-saving", "true");
  await interruptWrite(p);
  await p.keyboard.insertText(" and later");
  const backup = await p.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
    document.body.dataset.release = "true";
    return sessionStorage.getItem("wavmo.unsaved")!;
  });
  await expect(p.locator(".save-error")).toContainText("Couldn't save");
  expect((await stored(p))[0].content?.[0].text).toBe("Earlier");

  // Recreate the session at unload without triggering a second pagehide retry.
  const reopened = await context.newPage();
  await reopened.addInitScript(value => sessionStorage.setItem("wavmo.unsaved", value), backup);
  await reopened.goto("/playground?start=blank");
  await expect(prose(reopened)).toHaveText("Earlier and later");
  await expect(reopened.locator(".conflict")).toHaveCount(0);
  expect((await stored(reopened))[0].content?.[0].text).toBe("Earlier and later");
});

test("the library opens another document without writing to the unreadable one", async ({ page: p }) => {
  const unreadable = [paragraph("Keep this"), { type: "unknownBlock" }];
  await seed(p, unreadable);
  await button(p, "Create document").click();
  await expect.poll(() => p.evaluate(() => sessionStorage.getItem("wavmo.current"))).not.toBe("main");
  await expect(prose(p)).toBeFocused();
  await p.keyboard.insertText("Other manuscript");
  await button(p, "All documents").click();
  await button(p, "Open Untitled").click();
  await expect(button(p, "Retry")).toBeVisible();
  await p.reload();

  await button(p, "All documents").click();
  await expect(button(p, "Open Other manuscript")).toBeVisible();
  await expect(prose(p)).toHaveCount(0);
  await expect(p.locator('.file-card[data-active="true"]')).toHaveCount(0);
  await button(p, "Open Other manuscript").click();
  await expect(prose(p)).toBeFocused();
  await expect(prose(p)).toHaveText("Other manuscript");
  await p.keyboard.press("End");
  await p.keyboard.insertText("!");
  await p.reload();
  await expect(prose(p)).toHaveText("Other manuscript!");
  expect(await stored(p)).toEqual(unreadable);
});

for (const [name, blocks] of [
  ["only empty blocks", [{ type: "drawing" }, { type: "mathBlock" }, { type: "htmlBlock" }]],
  ["an empty content array", []],
] as const) {
  test("a stored document with " + name + " opens for writing", async ({ page: p }) => {
    await seed(p, [...blocks]);
    await p.reload();
    await expect(prose(p)).toBeFocused();
    await p.keyboard.insertText("First words");
    await p.reload();
    await expect(prose(p)).toHaveText("First words");
  });
}

test("readable text still opens beside an incomplete list", async ({ page: p }) => {
  await seed(p, [paragraph("Keep this"), { type: "bulletList", content: [] }]);
  await p.reload();
  await expect(prose(p)).toContainText("Keep this");
});

test("a pre-cut version survives an interrupted history write and replays only once", async ({page:p})=>{
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused();
  await p.evaluate(()=>{
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value,key){
      const request = put.call(this,value,key);
      if(key==="historyIndex"){
        IDBObjectStore.prototype.put=put;
        request.addEventListener("success",()=>this.transaction.abort());
      }
      return request;
    };
  });
  const cut="Keep a copy of this paragraph.";
  await p.keyboard.insertText("First line.");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText(cut);
  await p.keyboard.press("Shift+Home");
  await p.keyboard.press("Backspace");
  const key=await p.waitForFunction(()=>Object.keys(sessionStorage).find(k=>k.startsWith("wavmo.version."))!);
  const backup=await p.evaluate(k=>[k,sessionStorage.getItem(k)!],key);
  await p.reload();
  await expect(prose(p)).toContainText("First line.");
  await expect(prose(p)).not.toContainText(cut);
  // Simulate a committed IndexedDB write followed by a missed cleanup.
  await p.evaluate(([k,v])=>sessionStorage.setItem(k,v),backup);
  await p.reload();
  await expect(prose(p)).toContainText("First line.");
  expect(await p.evaluate(k=>sessionStorage.getItem(k),backup[0])).toBeNull();
  expect(await p.evaluate(()=>new Promise<number>((resolve,reject)=>{
    const db=indexedDB.open("wavmo-editor");
    db.onsuccess=()=>{
      const req=db.result.transaction("kv").objectStore("kv").get("historyIndex");
      req.onsuccess=()=>resolve(req.result.length);
      req.onerror=()=>reject(req.error);
      db.result.close();
    };
  }))).toBe(1);
  await button(p,"Inkwrite").click();
  await p.getByRole("menuitem",{name:"Version history"}).click();
  await p.getByRole("button",{name:/Writing version/}).click();
  await button(p,"Restore this version").click();
  await expect(prose(p)).toContainText(cut);
});
