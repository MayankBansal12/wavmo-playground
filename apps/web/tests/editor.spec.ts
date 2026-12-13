import { expect, test, type Page } from "@playwright/test";

const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => shots && page.screenshot({ path: `${shots}/${name}.png` });

// Each Playwright context starts blank. Exercise the real sample shortcut
// so drawing, math and recovery tests have a populated document.
async function openSample(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore sample" }).click();
  await expect(page.locator(".prose h1")).toHaveText("Welcome to Wavmo");
}

test.beforeEach(async ({ page }) => openSample(page));

const prose = (page: Page) => page.locator(".prose");
// The editor keeps an empty line at the end, so "the last paragraph" means the last one with text.
const lastText = (page: Page) => page.locator(".prose > p").filter({ hasText: /./ }).last();

async function newLine(page: Page) {
  await prose(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
}

test("sample renders every block", async ({ page }) => {
  await expect(page.locator(".math-inline .katex")).toHaveCount(1);
  await expect(page.locator(".math-block .katex")).toHaveCount(1);
  await expect(page.locator(".code-node .hljs-keyword").first()).toBeVisible();
  await expect(page.locator(".html-node iframe")).toBeVisible();
  await expect(page.locator(".drawing-node img")).toBeVisible();
  await shot(page, "01-write");
});

test("markdown shortcuts format as you type", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("## A heading");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- first");
  await page.keyboard.press("Enter");
  await page.keyboard.type("second");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Some **bold** and `code` and $x^2$ ok");
  await expect(page.locator(".prose h2").last()).toHaveText("A heading");
  await expect(page.locator(".prose ul:not([data-type]) li").last()).toHaveText("second");
  await expect(page.locator(".prose strong").last()).toHaveText("bold");
  await expect(page.locator(".prose p code").last()).toHaveText("code");
  await expect(page.locator(".math-inline")).toHaveCount(2);
});

test("prices with dollar signs stay text", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("It costs $5 and $10 today, or $5–$10 tomorrow");
  await expect(page.locator(".math-inline")).toHaveCount(1);
  await expect(page.locator(".prose p").last()).toHaveText("It costs $5 and $10 today, or $5–$10 tomorrow");
});

test("slash menu filters and inserts", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/h1");
  await expect(page.locator(".slash-menu button").first()).toHaveText(/Heading 1/);
  await shot(page, "02-slash");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Big title");
  await expect(page.locator(".prose h1").last()).toHaveText("Big title");

  await page.keyboard.press("Enter");
  await page.keyboard.type("/zzzz");
  await expect(page.getByText("No matching blocks")).toBeVisible();
  await expect(page.locator(".slash-menu")).toHaveCount(0);
});

test("math block: insert, edit, undo", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/math");
  await page.keyboard.press("Enter");
  const field = page.locator(".math-block textarea");
  await expect(field).toBeFocused();
  await field.fill("a^2 + b^2 = c^2");
  await page.keyboard.press("Enter");
  await expect(page.locator(".math-block")).toHaveCount(2);
  await expect(page.locator(".math-block").last().locator(".katex")).toBeVisible();
  // Cursor is back in the text after finishing.
  await page.keyboard.type("after");
  await expect(page.locator(".prose p").last()).toHaveText("after");

  // Escape keeps the edit, like every block; Ctrl+Z takes it back.
  await page.locator(".math-block .math-render").last().click();
  await page.locator(".math-block textarea").fill("changed");
  await page.keyboard.press("Escape");
  await expect(page.locator(".math-block").last()).toContainText("changed");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".math-block").last()).not.toContainText("changed");
});

test("empty math block is removed", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("$$ ");
  await expect(page.locator(".math-block textarea")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".math-block")).toHaveCount(1);
});

test("inline math edits in place", async ({ page }) => {
  await page.locator(".math-inline .math-render").click();
  const input = page.locator(".math-inline input");
  await expect(input).toBeFocused();
  await input.fill("\\pi r^2");
  await page.keyboard.press("Enter");
  await expect(page.locator(".math-inline .katex")).toContainText("π");
});

test("html block runs sandboxed and is editable", async ({ page }) => {
  const frame = page.frameLocator(".html-node iframe");
  await expect(frame.locator("#v")).toHaveText("387");
  await newLine(page);
  await page.keyboard.type("/html");
  await page.keyboard.press("Enter");
  const area = page.locator(".html-editor textarea");
  await expect(area).toBeFocused();
  await area.fill("<p id=x>hello from html</p>");
  await page.keyboard.press("Escape");
  await expect(page.frameLocator(".html-node iframe").last().locator("#x")).toHaveText("hello from html");
});

test("drawing: Escape clears the selected shape before returning to the document", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/draw");
  await page.keyboard.press("Enter");
  await expect(page.locator(".drawing-editor canvas").first()).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("r");
  const area = (await page.locator(".drawing-paper").boundingBox())!;
  await page.mouse.move(area.x + 50, area.y + 48);
  await page.mouse.down();
  await page.mouse.move(area.x + 250, area.y + 168, { steps: 8 });
  await page.mouse.up();
  await shot(page, "03-drawing-canvas");
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-editor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-editor")).toHaveCount(0);
  await expect.poll(() => page.locator(".drawing-node img").last().evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(200);
  await expect(page.locator(".drawing-node img")).toHaveCount(2);
});

test("reopening a drawing keeps what was drawn", async ({ page }) => {
  await page.locator(".drawing-node img").click();
  await expect(page.locator(".drawing-editor canvas").first()).toBeVisible({ timeout: 20_000 });
  // The sample has three boxes. A late scene load used to leave the last one offscreen.
  const drawingFits = () => page.locator(".drawing-paper canvas").first().evaluate(el => {
    const canvas = el as HTMLCanvasElement;
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    let left = width, right = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] < 128) continue;
      const x = (i >> 2) % width;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    return left > 0 && right < width - 1 && right - left > width * .7;
  });
  await expect.poll(drawingFits).toBe(true);
  await page.keyboard.press("Control+a");
  await page.getByTitle("Expand drawing").click();
  await page.getByTitle("All tools").click();
  await expect(page.locator(".drawing-editor")).toContainText("Stroke");
  await page.getByTitle("Return to page").click();
  await expect(page.locator(".drawing-editor")).not.toHaveClass(/expanded/);
  await expect.poll(drawingFits).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-editor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-node img")).toBeVisible();
});

test("work survives a reload", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("Remember me");
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator(".prose p").last()).toHaveText("Remember me");
});

test("a reload right after typing keeps the words; reset is not undone by a late save", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("Typed just before reload");
  await page.reload();
  await expect(page.locator(".prose p").last()).toHaveText("Typed just before reload");

  await newLine(page);
  await page.keyboard.type("old text");
  await page.getByRole("button", { name: "Wavmo" }).click();
  await page.getByRole("menuitem", { name: "Clear document…" }).click();
  await page.getByRole("dialog").getByRole("button",{name:"Start fresh"}).click();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator(".prose")).not.toContainText("old text");
});

test("copy and paste keeps drawings and HTML blocks", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator(".drawing-grip").click();
  await page.keyboard.press("Control+c");
  await newLine(page);
  await page.keyboard.press("Control+v");
  await expect(page.locator(".drawing-editor")).toHaveCount(0);
  await expect(page.locator(".drawing-node img")).toHaveCount(2);

  await page.locator(".html-label").click({ force: true });
  await page.keyboard.press("Control+c");
  await newLine(page);
  await page.keyboard.press("Control+v");
  await expect(page.frameLocator(".html-node iframe").last().locator("#v")).toHaveText("387");
});

test("returning from Documents puts the cursor back", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("before");
  await page.getByRole("button",{name:"All documents"}).click();
  await page.getByRole("button",{name:"Back to document"}).click();
  await expect(prose(page)).toBeFocused();
  await page.keyboard.type(" after");
  await expect(page.locator(".prose p").last()).toHaveText("before after");
});

test("a new link shows its edit and remove controls", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("visit site");
  await page.keyboard.press("Shift+Home");
  await page.locator(".bubble").getByRole("button", { name: "Link" }).click();
  await page.keyboard.type("example.com");
  await page.keyboard.press("Enter");
  await page.locator(".prose a").last().click();
  await expect(page.locator(".bubble")).toContainText("example.com");
  await expect(page.locator(".bubble").getByRole("button", { name: "Remove" })).toBeVisible();
});

test("Tab indents inside code instead of leaving it", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("```js ");
  await expect(page.locator(".code-node select").last()).toHaveValue("js");
  await page.keyboard.type("if (x) {");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("y();");
  await expect(page.locator(".code-node code").last()).toContainText("if (x) {\n  y();");
});

test("HTML blocks shrink to their content and stay bounded", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/html");
  await page.keyboard.press("Enter");
  const area = page.locator(".html-editor textarea");
  const frame = page.locator(".html-node iframe").last();
  await area.fill('<div style="height:600px">tall</div>');
  await expect.poll(() => frame.evaluate((f) => f.getBoundingClientRect().height)).toBeGreaterThan(590);
  await area.fill('<div style="height:20px">short</div>');
  await expect.poll(() => frame.evaluate((f) => f.getBoundingClientRect().height)).toBeLessThan(40);
  await area.fill('<div style="height:calc(100vh + 10px)">vh</div>');
  await page.waitForTimeout(1500);
  expect(await frame.evaluate((f) => f.getBoundingClientRect().height)).toBeLessThanOrEqual(1600);
});

test("blank lines survive a reload", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("first");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("third");
  await page.reload();
  const blank = page.locator(".prose > p").nth(-2);
  await expect.poll(() => blank.evaluate((p) => p.getBoundingClientRect().height)).toBeGreaterThan(10);
});

test("dropped images keep their order; unreadable ones say so", async ({ page }) => {
  await newLine(page);
  await page.evaluate(async () => {
    const png = async (color: string, name: string) => {
      const c = document.createElement("canvas");
      c.width = c.height = 8;
      const g = c.getContext("2d")!;
      g.fillStyle = color;
      g.fillRect(0, 0, 8, 8);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
      return new File([blob], name, { type: "image/png" });
    };
    const dt = new DataTransfer();
    dt.items.add(await png("red", "one.png"));
    dt.items.add(await png("blue", "two.png"));
    const target = document.querySelector(".prose > p:last-child")!;
    const r = target.getBoundingClientRect();
    target.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, clientX: r.left + 2, clientY: r.top + 4, bubbles: true, cancelable: true }));
  });
  await expect(page.locator(".prose .photo-frame img")).toHaveCount(2);
  await expect(page.locator(".prose .photo-frame img").nth(0)).toHaveAttribute("alt", "one");
  await expect(page.locator(".prose .photo-frame img").nth(1)).toHaveAttribute("alt", "two");

  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([1, 2, 3])], "broken.png", { type: "image/png" }));
    document.querySelector(".prose")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator(".save-error")).toContainText("broken.png");
});

// Round two (Astra 6.3 review)

async function blankDoc(page: Page) {
  await page.getByRole("button", { name: "Wavmo" }).click();
  await page.getByRole("menuitem", { name: "Clear document…" }).click();
  await page.getByRole("dialog").getByRole("button",{name:"Start fresh"}).click();
  await expect(page.locator(".prose > *")).toHaveCount(1);
}

async function pastePngs(page: Page, names: string[]) {
  await page.evaluate(async (names) => {
    const dt = new DataTransfer();
    for (const name of names) {
      const c = document.createElement("canvas");
      c.width = c.height = 8;
      c.getContext("2d")!.fillRect(0, 0, 8, 8);
      dt.items.add(new File([await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"))], name, { type: "image/png" }));
    }
    document.querySelector(".prose")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, names);
}

test("typing after inserting images starts a new line", async ({ page }) => {
  await newLine(page);
  await pastePngs(page, ["one.png", "two.png"]);
  await expect(page.locator(".prose .photo-frame img")).toHaveCount(2);
  await page.keyboard.type("caption");
  await expect(page.locator(".prose .photo-frame img")).toHaveCount(2);
  await expect(lastText(page)).toHaveText("caption");
});

test("clicking away from an HTML block keeps the edit", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/html");
  await page.keyboard.press("Enter");
  await page.locator(".html-editor textarea").fill("<p id=m>Monday</p>");
  await page.locator(".prose p").first().click();
  await page.keyboard.type("x");
  await expect(page.locator(".html-editor")).toHaveCount(0);
  await expect(page.locator(".prose p").first()).toContainText("x");
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.frameLocator(".html-node iframe").last().locator("#m")).toHaveText("Monday");
});

test("Enter right after inline math still starts a new line", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("## Fit for $T$");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Results below");
  await expect(page.locator(".prose h2").last().locator(".math-inline")).toHaveCount(1);
  await expect(lastText(page)).toHaveText("Results below");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- find $k$");
  await page.keyboard.press("Enter");
  await page.keyboard.type("next");
  const list = page.locator(".prose > ul:not([data-type])").last();
  await expect(list.locator("li").last()).toHaveText("next");
  await expect(list.locator("li").first().locator(".math-inline")).toHaveCount(1);
});

test("paragraphs are visibly separated while writing", async ({ page }) => {
  await blankDoc(page);
  await page.keyboard.type("one");
  await page.keyboard.press("Enter");
  await page.keyboard.type("two");
  const gap = await page.locator(".prose p").nth(1).evaluate((p) => parseFloat(getComputedStyle(p).marginTop));
  expect(gap).toBeGreaterThan(5);
});

test("one undo removes a new block entirely", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/math");
  await page.keyboard.press("Enter");
  await page.locator(".math-block textarea").fill("x^2");
  await page.keyboard.press("Enter");
  await expect(page.locator(".math-block")).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".math-block")).toHaveCount(1);

  await page.keyboard.type("/draw");
  await page.keyboard.press("Enter");
  await expect(page.locator(".drawing-editor canvas").first()).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("r");
  const area = (await page.locator(".drawing-paper").boundingBox())!;
  await page.mouse.move(area.x + 50, area.y + 48);
  await page.mouse.down();
  await page.mouse.move(area.x + 250, area.y + 168, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-editor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-node")).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".drawing-node")).toHaveCount(1);
});

test("clicking empty page space continues writing", async ({ page }) => {
  await blankDoc(page);
  await page.mouse.click(640, 600);
  await page.keyboard.type("hello");
  await expect(page.locator(".prose p").first()).toHaveText("hello");
});

test("a resting pointer doesn't pick slash items; the menu fits small windows", async ({ page }) => {
  await blankDoc(page);
  const caret = await page.locator(".prose p").first().boundingBox();
  await page.mouse.move(caret!.x + 40, caret!.y + 60);
  await page.keyboard.type("/");
  await expect(page.locator(".slash-menu")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".prose ul, .prose ol")).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 375 });
  await page.keyboard.type("/");
  const box = await page.locator(".slash-menu").boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(375);
});

test("a closing ``` line ends a code block", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("```js ");
  await page.keyboard.type("x = 1");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```");
  await page.keyboard.press("Enter");
  await page.keyboard.type("back to prose");
  await expect(page.locator(".code-node code").last()).toHaveText("x = 1");
  await expect(lastText(page)).toHaveText("back to prose");
});

test("Ctrl+K and [text](url) make links", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("see the docs");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("Control+k");
  await expect(page.locator(".bubble-input")).toBeFocused();
  await page.keyboard.type("example.com/docs");
  await page.keyboard.press("Enter");
  await expect(page.locator(".prose a").last()).toHaveAttribute("href", "https://example.com/docs");

  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Read [the source](example.com) today");
  await expect(page.locator(".prose a").last()).toHaveText("the source");
  await expect(lastText(page)).toHaveText("Read the source today");
  await expect(lastText(page).locator("a")).toHaveCount(1);
});

test("HTML blocks can't send requests", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/html");
  await page.keyboard.press("Enter");
  await page.locator(".html-editor textarea").fill('<p id=r>wait</p><script>fetch("https://example.com").then(()=>r.textContent="sent",()=>r.textContent="blocked")</script>');
  await page.keyboard.press("Escape");
  await expect(page.frameLocator(".html-node iframe").last().locator("#r")).toHaveText("blocked");
});

test("undoing a new block keeps the writing before it", async ({ page }) => {
  await blankDoc(page);
  await page.keyboard.type("First paragraph.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second paragraph.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/math");
  await page.keyboard.press("Enter");
  await page.locator(".math-block textarea").fill("x^2");
  await page.keyboard.press("Enter");
  await expect(page.locator(".math-block")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".math-block")).toHaveCount(0);
  await expect(page.locator(".prose")).toContainText("First paragraph.Second paragraph.");

  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Third.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("$$ ");
  await page.locator(".math-block textarea").fill("y");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".math-block")).toHaveCount(0);
  await expect(page.locator(".prose")).toContainText("Third.");
});

test("typing after creating a link continues the sentence", async ({ page }) => {
  await blankDoc(page);
  await page.keyboard.type("Visit the garden");
  await page.keyboard.press("Shift+Control+ArrowLeft");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("example.com/garden");
  await page.keyboard.press("Enter");
  await page.keyboard.type(" tomorrow.");
  await expect(lastText(page)).toHaveText("Visit the garden tomorrow.");
  await expect(page.locator(".prose a")).toHaveText("garden");
});

test("inline drawing grows, saves on click away and leaves the cursor at the click", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const preview = page.locator(".drawing-node img");
  const original = await preview.getAttribute("src");
  await preview.click();
  const paper = page.locator(".drawing-paper");
  await expect(paper.locator("canvas").first()).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".drawing-editor .App-top-bar")).toBeHidden();
  const box = (await paper.boundingBox())!;
  expect(box.width).toBeLessThan(390);
  await page.getByTitle("Pen", { exact: true }).click();
  await page.mouse.move(box.x + 45, box.y + 138);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + box.height - 15, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await paper.boundingBox())!.height).toBeGreaterThan(box.height);
  const text = page.locator(".prose > p").filter({ hasText: "Excalidraw" });
  await text.click();
  await expect(preview).toBeVisible();
  await expect(preview).not.toHaveAttribute("src", original!);
  await page.keyboard.press("End");
  await page.keyboard.type(" back here");
  await expect(text).toContainText("back here");
  const updated = await preview.getAttribute("src");
  await page.reload();
  await expect(preview).toHaveAttribute("src", updated!);
});

test("a new drawing stays editable through expand, Escape and Ctrl+Z", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/draw");
  await page.keyboard.press("Enter");
  const paper = page.locator(".drawing-paper");
  await expect(paper.locator("canvas").first()).toBeVisible({ timeout: 20000 });
  await page.getByTitle("Text", { exact: true }).click();
  await paper.click({ position: { x: 100, y: 100 } });
  await page.locator(".excalidraw-wysiwyg").fill("Inline label");
  await page.keyboard.press("Escape");
  await page.getByTitle("Expand drawing").click();
  await expect(page.locator(".drawing-editor")).toHaveClass(/expanded/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-editor")).toHaveCount(0);
  await expect(page.locator(".drawing-node img").last()).toHaveAttribute("src", /Inline%20label/);
  await expect(prose(page)).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".drawing-node")).toHaveCount(1);
});

test("writing preferences persist locally and stay out of the rendered document", async ({ page }) => {
  await page.getByTitle("Writing appearance").click();
  await page.locator(".appearance select").selectOption("Serif");
  await page.locator(".appearance input[type=range]").fill("26");
  await page.getByText("Loose", { exact: true }).click();
  await page.getByText("Wide", { exact: true }).click();
  await page.getByText("Dark", { exact: true }).click();
  await expect(prose(page)).toHaveCSS("font-family", /Georgia/);
  await expect(prose(page)).toHaveCSS("line-height", "52px");
  await expect(page.locator(".editor")).toHaveCSS("max-width", "960px");
  await page.reload();
  await expect(prose(page)).toHaveCSS("font-size", "26px");
  await expect(page.locator(".app")).toHaveAttribute("data-theme", "Dark");
  await page.getByTitle("Writing appearance").click();
  await page.getByTitle("Reset appearance").click();
  await expect(prose(page)).toHaveCSS("font-size", "18px");
});

test("selection formatting persists in HTML download and reload", async ({ page }) => {
  const first = page.locator(".prose > p").first();
  await first.dblclick();
  await page.getByTitle("Underline (Ctrl+U)").click();
  await page.getByTitle("Font and size").click();
  await page.getByLabel("Font family").selectOption("Mono");
  await page.getByLabel("Font size").selectOption("24");
  await page.getByTitle("Color, highlight and alignment").click();
  await page.getByTitle("Blue text").click();
  await page.getByTitle("Yellow highlight").click();
  await page.getByTitle("Align center").click();
  await expect(first).toHaveCSS("text-align", "center");
  await expect(first.locator("u")).toBeVisible();
  await page.getByRole("button",{name:"Wavmo"}).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Download HTML" }).click();
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(await (await download).path(), "utf8");
  expect(html).toContain("font-size:24px");
  expect(html).toContain("background-color:light-dark");
  expect(html).toContain('style="text-align:center"');
  await page.reload();
  await expect(first.locator("[data-wavmo-highlight]")).toHaveCSS("font-size", "24px");
  await first.locator("[data-wavmo-highlight]").dblclick();
  await page.getByTitle("Color, highlight and alignment").click();
  await page.getByTitle("Clear formatting").click();
  await expect(first.locator("span, u")).toHaveCount(0);
  await expect(first).not.toHaveCSS("text-align", "center");
});

test("text style can switch between heading, quote and body on a small screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.locator(".prose > p").first().dblclick();
  await page.getByTitle("Font and size").click();
  const style = page.getByLabel("Text style");
  await style.selectOption("H2");
  await expect(page.locator(".prose h2").first()).toContainText("calm place");
  await style.selectOption("Quote");
  await expect(page.locator(".prose blockquote").first()).toContainText("calm place");
  await style.selectOption("Body");
  await expect(page.locator(".prose > p").first()).toContainText("calm place");
  await page.getByTitle("Color, highlight and alignment").click();
  await expect(page.getByTitle("Clear formatting")).toBeInViewport({ ratio: 1 });
});

test("a blank drawing opens with a pen, saves on Escape and disappears if left empty", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("/draw");
  await page.keyboard.press("Enter");
  const pen = page.getByTitle("Pen", { exact: true });
  await expect(pen).toHaveAttribute("aria-pressed", "true", { timeout: 20000 });
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-node")).toHaveCount(1);
  await expect(prose(page)).toBeFocused();
  await page.keyboard.type("/draw");
  await page.keyboard.press("Enter");
  await expect(pen).toHaveAttribute("aria-pressed", "true");
  const box = (await page.locator(".drawing-paper").boundingBox())!;
  await page.mouse.move(box.x + 50, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 178, box.y + 115, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-node img")).toHaveCount(2);
  await page.keyboard.type("Following paragraph");
  await expect(lastText(page)).toContainText("Following paragraph");
});

test("formatting is direct on a selection, pinned formatting follows the caret", async ({ page }) => {
  const text = page.locator(".prose>p").first();
  await text.dblclick();
  const selected = await page.evaluate(() => getSelection()!.toString());
  await page.getByTitle("Font and size").click();
  await page.getByLabel("Font family").selectOption("Hand");
  await page.getByLabel("Font size").selectOption("28");
  await expect(text.locator("[data-wavmo-fontsize]")).toHaveText(selected);
  await expect(text).toHaveCSS("font-size", "18px");
  await page.getByRole("button", { name: "Format", exact: true }).click();
  await expect(page.getByLabel("Font family")).toHaveValue("Hand");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.getByLabel("Font family").selectOption("Serif");
  await page.getByLabel("Font size").selectOption("32");
  await page.keyboard.type("New voice");
  await expect(lastText(page).locator("[data-wavmo-fontsize]")).toHaveText("New voice");
  await expect(lastText(page).locator("[data-wavmo-fontsize]")).toHaveCSS("font-size", "32px");
  await expect(text.locator("[data-wavmo-fontsize]")).toHaveText(selected);
});

async function sketch(page: Page) {
  await newLine(page);
  await page.keyboard.type("/draw");
  await page.keyboard.press("Enter");
  await expect(page.getByTitle("Pen", { exact: true })).toHaveAttribute("aria-pressed", "true", { timeout: 15000 });
  const box = (await page.locator(".drawing-paper").boundingBox())!;
  await page.mouse.move(box.x + 32, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 202, box.y + 130, { steps: 12 });
  await page.mouse.up();
}

test("a stroke survives immediate reload without leaving the drawing", async ({ page }) => {
  await sketch(page);
  await page.reload();
  await expect(page.locator(".drawing-node")).toHaveCount(2);
  if (await page.locator(".drawing-editor").count()) {
    await expect(page.locator(".drawing-editor canvas").first()).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await expect(page.locator(".drawing-node img")).toHaveCount(2);
  await expect.poll(() => page.locator(".drawing-node img").last().evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(160);
});

test("inline and expanded drawing share stroke styles, undo and redo", async ({ page }) => {
  await sketch(page);
  await page.keyboard.press("Control+a");
  await page.getByTitle("Stroke color and width").click();
  await page.getByTitle("Blue", { exact: true }).click();
  const indicator = page.getByTitle("Stroke color and width").locator("i");
  await expect(indicator).toHaveCSS("background-color", "rgb(52, 92, 189)");
  await page.getByTitle("Expand drawing").click();
  await page.getByTitle("More drawing tools").click();
  await page.getByTitle("Undo drawing").click();
  await expect(indicator).not.toHaveCSS("background-color", "rgb(52, 92, 189)");
  await page.getByTitle("Redo drawing").click();
  await expect(indicator).toHaveCSS("background-color", "rgb(52, 92, 189)");
  await page.getByTitle("Return to page").click();
  await expect(page.locator(".drawing-editor")).not.toHaveClass(/expanded/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-editor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-node img").last()).toHaveAttribute("src", /345cbd/i);
});

test("two tabs keep both edits and offer a recoverable separate draft", async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".prose h1")).toBeVisible();
  await newLine(page);
  await page.keyboard.type("alpha");
  await page.waitForTimeout(550);
  await newLine(other);
  await other.keyboard.type("beta");
  await expect(other.getByRole("status")).toContainText("saved separately");
  await other.reload();
  await expect(lastText(other)).toHaveText("beta");
  await page.reload();
  await expect(lastText(page)).toHaveText("alpha");
  await other.getByRole("button", {name:"Open latest"}).click();
  await expect(lastText(other)).toHaveText("alpha");
  await other.getByRole("button", { name: "Wavmo" }).click();
  await other.getByRole("menuitem", { name: "Version history" }).click();
  await other.getByRole("button", { name: /Separate draft.*beta/ }).click();
  await other.getByRole("button", { name: "Restore this version" }).click();
  await expect(lastText(other)).toHaveText("beta");
});

test("replacement undo and persistent recovery restore previous writing", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("My irreplaceable text");
  await blankDoc(page);
  await page.keyboard.press("Control+z");
  await expect(prose(page)).toContainText("My irreplaceable text");
  await blankDoc(page);
  await page.reload();
  await page.getByRole("button", {name:"Wavmo"}).click();
  await page.getByRole("menuitem", {name:"Restore previous document"}).click();
  await page.getByRole("dialog").getByRole("button",{name:"Restore"}).click();
  await expect(page.locator(".replace-notice")).toContainText("Version restored");
  await expect(prose(page)).toContainText("My irreplaceable text");
});

test("Page takes you back to the caret", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("Before");
  await page.getByTitle("Writing appearance").click();
  await page.getByRole("button", {name:"Sepia"}).click();
  await page.keyboard.press("Escape");
  await page.keyboard.type(" and after");
  await expect(lastText(page)).toHaveText("Before and after");
  await expect(prose(page)).toBeFocused();
  await page.keyboard.type(" again");
  await expect(lastText(page)).toHaveText("Before and after again");
});


test("Write from an expanded drawing continues before the next heading", async ({ page }) => {
  await page.locator(".drawing-node img").click();
  await page.getByTitle("Expand drawing").click();
  await page.getByTitle("Back to writing", { exact: true }).click();
  await page.keyboard.type("Notes after this diagram");
  await expect(page.locator(".drawing-editor")).toHaveCount(0);
  await expect(page.locator(".prose > p").filter({hasText:"Notes after this diagram"})).toHaveCount(1);
  await expect(page.locator(".prose > h2").last()).toHaveText("Anything else");
});

test("clicking a paragraph after the diagram keeps the text under the pointer", async ({ page }) => {
  await page.locator(".drawing-node img").click();
  await expect(page.locator(".drawing-editor canvas").first()).toBeVisible();
  const below = page.locator(".prose > h2").last();
  await below.evaluate(el => el.scrollIntoView({block:"center"}));
  const before = (await below.boundingBox())!.y;
  await below.click();
  await expect(page.locator(".drawing-editor")).toHaveCount(0);
  expect(Math.abs((await below.boundingBox())!.y - before)).toBeLessThan(3);
  await page.keyboard.type(" here");
  await expect(below).toContainText("here");
});

test("drawing checkpoints preserve edits while the canvas stays open", async ({ page }) => {
  await sketch(page);
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const req = indexedDB.open("wavmo-editor");
      req.onsuccess = () => resolve(req.result);
    });
    return new Promise<number>(resolve => {
      const req = db.transaction("kv").objectStore("kv").get("doc");
      req.onsuccess = () => {
        db.close();
        resolve(req.result?.content.filter((item: {type: string; attrs: {svg: string}}) => item.type === "drawing" && item.attrs?.svg).length ?? 0);
      };
    });
  })).toBe(2);
  await expect(page.locator(".drawing-editor")).toBeVisible();
  await page.reload();
  await expect(page.locator(".drawing-node img")).toHaveCount(2);
});

test("three writers can access both separate drafts after switching back to latest", async ({page,context}) => {
  const a = await context.newPage(), b = await context.newPage();
  for (const tab of [a,b]) {
    await tab.goto("/");
    await expect(tab.locator(".prose h1")).toBeVisible();
  }
  await newLine(page);
  await page.keyboard.type("main entry");
  await page.waitForTimeout(550);
  for (const [tab, value] of [[a,"green apple"],[b,"blue berry"]] as const) {
    await newLine(tab);
    await tab.keyboard.type(value);
    await expect(tab.getByRole("status")).toContainText("saved separately");
  }
  await a.bringToFront();
  await a.getByRole("button", {name:"Open latest"}).click();
  await expect(lastText(a)).toHaveText("main entry");
  await a.getByRole("button", {name:"Wavmo"}).click();
  await a.getByRole("menuitem", {name:"Version history"}).click();
  await a.getByRole("button", {name:/blue berry/}).click();
  const preview = a.frameLocator("dialog iframe");
  await expect(preview.locator(".changed")).toContainText("blue berry");
  await preview.locator(".changed").click();
  await a.keyboard.press("Escape");
  await expect(lastText(a)).toHaveText("main entry");
  for (const value of ["green apple", "blue berry", "main entry"]) {
    await a.getByRole("button", {name:"Wavmo"}).click();
    await a.getByRole("menuitem", {name:"Version history"}).click();
    await a.getByRole("button", {name:new RegExp(value)}).first().click();
    await expect(preview.locator(".changed")).toContainText(value);
    await a.getByRole("button", {name:"Restore this version"}).click();
    await expect(lastText(a)).toHaveText(value);
    await a.reload();
    await expect(lastText(a)).toHaveText(value);
  }
});


test("typing immediately after drawing a stroke and pressing Write keeps the first character", async ({ page }) => {
  await sketch(page);
  await page.getByTitle("Back to writing", { exact: true }).click();
  await page.keyboard.type("Instant continuation");
  await expect(lastText(page)).toHaveText("Instant continuation");
  await expect(page.locator(".drawing-node img")).toHaveCount(2);
});

test("a compact diagram keeps its neighbours in place while editing", async ({ page }) => {
  for (const width of [1080, 375]) {
    await page.setViewportSize({width, height:812});
    const diagram = page.locator(".drawing-node");
    const below = page.locator(".prose > h2").last();
    await diagram.evaluate(el => el.scrollIntoView({ block:"center" }));
    const top = (await below.boundingBox())!.y;
    await diagram.locator("img").click();
    await expect(page.getByTitle("Expand drawing")).toBeVisible();
    expect(Math.abs((await below.boundingBox())!.y - top)).toBeLessThan(3);
    await page.keyboard.press("Escape");
    await expect(diagram.locator("img")).toBeVisible();
    expect(Math.abs((await below.boundingBox())!.y - top)).toBeLessThan(3);
  }
});

test("narrow selection controls leave nearby lines visible at either end of the screen", async ({page}) => {
  await page.setViewportSize({width:375,height:812});
  await page.locator(".prose > p").first().dblclick();
  await page.getByTitle("Color, highlight and alignment").click();
  const menu = page.locator(".bubble");
  await expect(menu).toBeVisible();
  const line = (await page.locator(".prose > p").first().boundingBox())!;
  const rect = (await menu.boundingBox())!;
  expect(rect.y > line.y + line.height || rect.y+rect.height < line.y).toBe(true);
  await page.keyboard.press("ArrowRight");
  await newLine(page);
  await page.keyboard.type("Bottom selection");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await expect(menu).toBeVisible();
  await expect.poll(async () => {
    const box=(await menu.boundingBox())!;
    return (await lastText(page).boundingBox())!.y - box.y - box.height;
  }).toBeGreaterThan(0);
});

test("separate draft excerpts identify edits when another writer changed an earlier heading", async ({page,context}) => {
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".prose h1")).toBeVisible();
  await page.locator(".prose h1").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" in another tab");
  await page.waitForTimeout(600);
  await other.locator(".prose h2").nth(1).click();
  await other.keyboard.press("End");
  await other.keyboard.type(" with notes");
  await expect(other.getByRole("status")).toContainText("saved separately");
  await page.bringToFront();
  await page.getByRole("button", {name:"Wavmo"}).click();
  await page.getByRole("menuitem", {name:"Version history"}).click();
  await page.getByRole("button", {name:/Separate draft.*Math with notes/}).click();
  await expect(page.frameLocator("dialog iframe").locator(".changed")).toHaveText("Math with notes");
});

test("copying a saved version preserves formulas and labels without replacing the writing", async ({page,context}) => {
  await context.grantPermissions(["clipboard-read","clipboard-write"]);
  await blankDoc(page);
  await page.getByRole("button", {name:"Wavmo"}).click();
  await page.getByRole("menuitem", {name:"Version history"}).click();
  await page.getByRole("button", {name:/Before replacement/}).click();
  await page.getByRole("button", {name:"Copy text"}).click();
  const copy = await page.evaluate(() => navigator.clipboard.readText());
  expect(copy).toContain("You write · Document · Publish");
  expect(copy).toContain("$\\varphi = \\frac");
  await page.keyboard.press("Escape");
  await page.keyboard.type("Still here");
  await expect(lastText(page)).toHaveText("Still here");
});

test("history on a narrow screen keeps the selected copy and explanation in view", async ({page}) => {
  await page.setViewportSize({width:375, height:812});
  const open = async () => {
    await page.getByRole("button", {name:"Wavmo"}).click();
    await page.getByRole("menuitem", {name:"Version history"}).click();
  };
  await open();
  await expect(page.locator("dialog nav p")).toContainText("Copies appear");
  await expect(page.locator("dialog nav p")).toBeInViewport({ratio:.99});
  await page.keyboard.press("Escape");
  await blankDoc(page);
  await open();
  await expect(page.locator(".replace-notice")).toBeHidden();
  const card = page.getByRole("button",{name:/Before replacement/});
  await expect(card).toBeInViewport({ratio:.99});
  await card.click();
  await expect(card).toBeInViewport({ratio:.99});
  await page.getByRole("button",{name:"Close version history"}).click();
  await page.keyboard.type("Back to typing");
  await expect(lastText(page)).toHaveText("Back to typing");
});

test("dismissing the file menu or cancelling a replacement resumes typing", async ({page}) => {
  await newLine(page);
  await page.keyboard.type("Here");
  const file = page.getByRole("button",{name:"Wavmo"});
  await file.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.type(" I");
  await expect(lastText(page)).toHaveText("Here I");
  await file.click();
  await page.getByRole("menuitem",{name:"Clear document…"}).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.type(" am");
  await expect(lastText(page)).toHaveText("Here I am");
});

test("history returns to the precise caret after keyboard navigation", async ({page}) => {
  await newLine(page);
  await page.keyboard.type("Original");
  for (const key of ["Home","End"]) {
    await page.keyboard.press(key);
    await page.getByRole("button",{name:"Wavmo"}).click();
    await page.getByRole("menuitem",{name:"Version history"}).click();
    await page.getByRole("button",{name:"Close version history"}).click();
    await page.keyboard.type(key);
  }
  await expect(lastText(page)).toHaveText("HomeOriginalEnd");
});

test("a touch tool change immediately after drawing accepts the first label", async ({browser}) => {
  const mobile = await browser.newContext({isMobile:true, hasTouch:true, viewport:{width:375,height:812}});
  try {
    const page = await mobile.newPage();
    await openSample(page);
    await expect(prose(page)).toBeVisible();
    await newLine(page);
    await page.keyboard.type("/draw");
    await page.keyboard.press("Enter");
    await page.getByTitle("Rectangle",{exact:true}).tap();
    const area = (await page.locator(".drawing-paper").boundingBox())!;
    const session = await mobile.newCDPSession(page);
    const touch = (type:"touchStart"|"touchMove"|"touchEnd", x=0, y=0) =>
      session.send("Input.dispatchTouchEvent", {type, touchPoints: type === "touchEnd" ? [] : [{x:area.x+x,y:area.y+y}]});
    await touch("touchStart",40,60);
    for (let i=1;i<=8;i++) await touch("touchMove",40+23*i,60+18*i);
    await touch("touchEnd");
    const text = page.getByTitle("Text",{exact:true});
    await text.tap();
    await expect(text).toHaveAttribute("aria-pressed","true");
    await page.touchscreen.tap(area.x+130,area.y+137);
    await page.keyboard.type("First label");
    await expect(page.locator(".excalidraw-wysiwyg")).toHaveCount(1);
    await page.getByTitle("Back to writing",{exact:true}).tap();
    await page.keyboard.type("Bravo");
    await expect(lastText(page)).toHaveText("Bravo");
    await expect(page.locator(".drawing-node img").last()).toHaveAttribute("src",/First%20label/);
    await page.reload();
    await expect(lastText(page)).toHaveText("Bravo");
    await expect(page.locator(".drawing-node img").last()).toHaveAttribute("src",/First%20label/);
    await expect(page.frameLocator(".html-node iframe").locator("#s")).toBeVisible();
    await expect(lastText(page)).toBeInViewport({ ratio: .99 });
  } finally { await mobile.close(); }
});

test("formatting-only conflicts name the change and preserve both styles", async ({page,context}) => {
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".prose h1")).toBeVisible();
  for (const [tab,shortcut] of [[page,"Control+b"],[other,"Control+i"]] as const) {
    await tab.bringToFront();
    await tab.locator(".prose>p").first().dblclick();
    await tab.keyboard.press(shortcut);
    await tab.waitForTimeout(480);
  }
  await expect(other.getByRole("status")).toContainText("saved separately");
  await page.bringToFront();
  await page.getByRole("button",{name:"Wavmo"}).click();
  await page.getByRole("menuitem",{name:"Version history"}).click();
  await page.getByRole("button",{name:/Formatting changed · Italic/}).click();
  await expect(page.frameLocator("dialog iframe").locator(".changed em")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".prose>p").first().locator("strong")).toBeVisible();
});

test("inspecting a diagram leaves the document unchanged until text is entered", async ({ page }) => {
  const start = await page.locator(".prose > p").count();
  await page.locator(".drawing-node img").click();
  await page.getByTitle("Back to writing",{exact:true}).click();
  await expect(page.locator(".drawing-editor")).toHaveCount(0);
  await expect(page.locator(".prose > p")).toHaveCount(start);
  await page.reload();
  await expect(page.locator(".prose > p")).toHaveCount(start);
  await page.locator(".drawing-node img").click();
  await page.getByTitle("Back to writing",{exact:true}).click();
  await page.keyboard.type("My caption");
  await expect(page.locator(".prose > p").filter({hasText:"My caption"})).toHaveCount(1);
  await expect(page.locator(".prose > h2").last()).toHaveText("Anything else");
});

test("opening the latest copy stays at the same paragraph without reloading", async ({page,context}) => {
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.locator(".prose h1")).toBeVisible();
  for (const [tab, text] of [[page,"first"], [second,"other"]] as const) {
    await tab.bringToFront();
    await tab.locator(".prose>p").first().click();
    await tab.keyboard.press("Home");
    await tab.keyboard.type(text);
    await tab.waitForTimeout(550);
  }
  const paragraph = second.locator(".prose>p").first();
  await second.getByRole("button", {name:"Open latest"}).click();
  await expect(paragraph).toHaveText(/^first/);
  await expect(paragraph).toBeInViewport({ratio:.99});
  await second.keyboard.type(" here");
  await expect(paragraph).toHaveText(/^first here/);
  await expect(second.locator(".conflict")).toHaveCount(0);
});

test("the first caption after a diagram respects pinned typography", async ({ page }) => {
  await page.locator(".drawing-node img").click();
  await page.getByTitle("Back to writing",{exact:true}).click();
  await page.getByRole("button", {name:"Format",exact:true}).click();
  await page.getByLabel("Font family").selectOption("Serif");
  await page.getByLabel("Font size").selectOption("24");
  await page.keyboard.type("Caption");
  const caption = page.locator(".prose > p").filter({hasText:"Caption"});
  await expect(caption.locator("[data-wavmo-fontfamily]")).toHaveAttribute("data-wavmo-fontfamily","Serif");
  await expect(caption.locator("[data-wavmo-fontsize]")).toHaveCSS("font-size","24px");
});

test("Open latest follows a paragraph across insertions earlier in the document", async ({page,context}) => {
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".prose h1")).toBeVisible();
  await page.bringToFront();
  await page.locator(".prose > p").first().click();
  await page.keyboard.press("Home");
  await page.keyboard.type("Added");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  await other.bringToFront();
  await prose(other).focus();
  await other.keyboard.press("Control+End");
  await other.keyboard.type("Only in this draft");
  await other.getByRole("button", {name:"Open latest"}).click();
  await expect(other.locator(".prose > p").first()).toHaveText("Added");
  await other.keyboard.type("Intended last line");
  await expect(other.locator(".prose > p").last()).toHaveText("Intended last line");
  await expect(other.locator(".prose blockquote")).not.toContainText("Intended");
});

test("Ctrl+B starts a bold caption after Write", async ({page}) => {
  await page.locator(".drawing-node img").click();
  await page.getByTitle("Back to writing",{exact:true}).click();
  await page.keyboard.press("Control+b");
  await page.keyboard.type("Bold caption");
  await expect(page.locator(".prose > p strong")).toHaveText("Bold caption");
});

test("abandoning a formatted caption leaves no blank paragraph or saved edit", async ({page}) => {
  for (const width of [1080,375]) {
    await page.setViewportSize({width,height:812});
    const paragraphs = page.locator(".prose>p");
    const count = await paragraphs.count();
    await page.locator(".drawing-node img").click();
    await page.getByTitle("Back to writing",{exact:true}).click();
    await page.keyboard.press("Control+b");
    await page.keyboard.press("Control+b");
    await page.locator(".prose>h2").last().click();
    await expect(paragraphs).toHaveCount(count);
    await page.reload();
    await expect(paragraphs).toHaveCount(count);
  }
});

test("undo removes the whole formatted caption, then redo preserves the style", async ({page}) => {
  const count = await page.locator(".prose > p").count();
  await page.locator(".drawing-node img").click();
  await page.getByTitle("Back to writing",{exact:true}).click();
  await page.keyboard.press("Control+b");
  await page.keyboard.type("Brief caption");
  const strong = page.locator(".prose > p strong");
  await expect(strong).toHaveText("Brief caption");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".prose > p")).toHaveCount(count);
  await expect(page.locator(".ProseMirror-gapcursor")).toHaveCount(1);
  await page.keyboard.press("Control+y");
  await expect(strong).toHaveText("Brief caption");
  await page.keyboard.press("Control+z");
  await page.keyboard.type("Replacement");
  await expect(page.locator(".prose>h2").last()).toHaveText("Anything else");
  await expect(page.locator(".prose>p").filter({hasText:"Replacement"})).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await page.locator(".prose>h2").last().click();
  await page.reload();
  await expect(page.locator(".prose > p")).toHaveCount(count);
});

test("a same-tab reload restores the exact editing point in a long document", async ({ page }) => {
  for (const width of [1080,375]) {
    await page.setViewportSize({width, height:760});
    const heading = page.locator(".prose > h2").filter({hasText:"Drawings"});
    await heading.evaluate(el => el.scrollIntoView({block:"center"}));
    await heading.click();
    await page.keyboard.press("Home");
    await page.keyboard.type("My ");
    const top = (await heading.boundingBox())!.y;
    await page.reload();
    await expect(heading).toBeInViewport();
    await expect(prose(page)).toBeFocused();
    await expect.poll(async () => Math.abs((await heading.boundingBox())!.y-top)).toBeLessThan(4);
    await page.keyboard.type("saved ");
    await expect(heading).toContainText("My saved ");
  }
});

test("a shorter viewport keeps the active line visible across reload", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await newLine(page);
  await page.keyboard.type("Continue");
  const line = lastText(page);
  await line.evaluate(el => el.closest(".write-pane")!.scrollTop += el.getBoundingClientRect().top - 644);
  await page.setViewportSize({ width: 375, height: 425 });
  await page.reload();
  await expect(line).toHaveText("Continue");
  await expect(line).toBeInViewport({ ratio: 1 });
  await expect(prose(page)).toBeFocused();
  await page.keyboard.type(" here");
  await expect(line).toHaveText("Continue here");
});

test("reloading after scrolling away keeps the reading position without a hidden typing target", async ({ page }) => {
  await newLine(page);
  await page.keyboard.type("Keep this");
  await page.locator(".write-pane").evaluate(el => el.scrollTop = 0);
  await page.reload();
  await expect(prose(page).locator("h1")).toBeInViewport();
  await expect(prose(page)).not.toBeFocused();
  await page.keyboard.type("x");
  await expect(lastText(page)).toHaveText("Keep this");
  await prose(page).locator("h1").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" again");
  await expect(prose(page).locator("h1")).toContainText("Wavmo again");
});

test("outline moves a complete section with its subsections in a single undo", async ({page}) => {
  await blankDoc(page);
  for (const line of ["## One","Alpha","### Nested","Inside","## Two","Beta"]) {
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
  }
  await page.getByRole("button",{name:"Outline",exact:true}).click();
  await expect(page.locator(".word-count")).toHaveText("6 words");
  const blocks = page.locator(".prose > :is(h2,h3,p)").filter({hasText:/./});
  await page.getByTitle("One",{exact:true}).hover();
  await page.getByRole("button",{name:"Move One down"}).click();
  await expect(blocks).toHaveText(["Two","Beta","One","Alpha","Nested","Inside"]);
  await page.keyboard.press("Control+z");
  await expect(blocks).toHaveText(["One","Alpha","Nested","Inside","Two","Beta"]);
  await page.keyboard.press("Control+Shift+z");
  await expect(blocks).toHaveText(["Two","Beta","One","Alpha","Nested","Inside"]);
  await page.reload();
  await expect(blocks).toHaveText(["Two","Beta","One","Alpha","Nested","Inside"]);
});

test("outline jumps back to a sentence after editing a preceding section", async ({page}) => {
  const end = lastText(page);
  await end.click();
  await page.keyboard.press("End");
  await page.keyboard.type("Here");
  await page.getByRole("button",{name:"Outline",exact:true}).click();
  await page.locator(".outline").getByRole("button",{name:"Math",exact:true}).click();
  await page.keyboard.type("Earlier ");
  await expect(page.locator(".prose h2").filter({hasText:"Math"})).toHaveText("Earlier Math");
  await page.getByRole("button",{name:"Back to passage"}).click();
  await page.keyboard.type(" again");
  await expect(end).toContainText("Here again");
});

test("outline moves a diagram with its heading and preserves it on undo", async ({ page }) => {
  const drawing = page.locator(".drawing-node img");
  const src = await drawing.getAttribute("src");
  await page.getByRole("button",{name:"Outline",exact:true}).click();
  await page.getByTitle("Drawings",{exact:true}).hover();
  await page.getByRole("button",{name:"Move Drawings up"}).click();
  await expect(page.locator(".prose h2")).toHaveText(["Write the way you think","Math","Drawings","Code","Anything else"]);
  await expect(drawing).toHaveAttribute("src",src!);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".prose h2")).toHaveText(["Write the way you think","Math","Code","Drawings","Anything else"]);
  await expect(drawing).toHaveAttribute("src",src!);
});

test("find and replace handles mixed formatting, word boundaries and a single undo", async ({page}) => {
  await blankDoc(page);
  await page.keyboard.type("cache ");
  await page.keyboard.press("Control+b");
  await page.keyboard.type("cache");
  await page.keyboard.press("Control+b");
  await page.keyboard.type(" CACHE cached cache.key");
  await page.keyboard.press("Control+f");
  await page.getByLabel("Find text").fill("cache cache");
  await expect(page.locator(".find-field").first()).toContainText("1 / 2");
  await expect(page.locator(".find-hit.current")).toHaveCount(2);
  await page.getByLabel("Find text").fill("cache");
  await expect(page.locator(".find-hit")).toHaveCount(5);
  await page.getByTitle("Match case").click();
  await page.getByTitle("Whole words").click();
  await expect(page.locator(".find-hit")).toHaveCount(3);
  await page.getByTitle("Show replacement").click();
  await page.getByLabel("Replace with").fill("store");
  await page.getByRole("button",{name:"Replace all"}).click();
  await expect(prose(page)).toHaveText("store store CACHE cached store.key");
  await expect(page.locator(".prose strong")).toHaveText("store");
  await page.getByTitle("Undo replacement").click();
  await expect(prose(page)).toHaveText("cache cache CACHE cached cache.key");
  await page.getByLabel("Find text").fill("cache.key");
  await expect(page.locator(".find-hit")).toHaveCount(1);
  await page.keyboard.press("Control+Enter");
  await page.keyboard.type("token");
  await expect(prose(page)).toHaveText("cache cache CACHE cached token");
});

test("find returns to the original insertion point without changing the document", async ({page}) => {
  const intro = page.locator(".prose > p").first();
  await intro.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+f");
  await page.keyboard.type("Drawings");
  await expect(page.locator(".find-hit.current")).toBeInViewport();
  await page.keyboard.press("Escape");
  await page.keyboard.type(" Next.");
  await expect(intro).toContainText("here. Next.");
  await expect(page.locator(".find-hit")).toHaveCount(0);
});

test("a dated journal entry accepts immediate writing in focus mode", async ({page}) => {
  await blankDoc(page);
  await page.getByRole("button", { name: "Journal entry" }).click();
  await page.keyboard.insertText("A quiet morning");
  await expect(page.locator(".prose h2")).toHaveText(await page.evaluate(() => new Date().toLocaleDateString(undefined, {dateStyle:"full"})));
  await page.keyboard.press("Control+Shift+Period");
  await expect(page.locator(".topbar")).toBeHidden();
  await page.keyboard.type(" outside");
  await expect(page.locator(".prose p")).toHaveText("A quiet morning outside");
  await page.locator(".prose p").dblclick();
  await expect(page.locator(".focus-count")).toContainText("1 of ");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("End");
  await page.keyboard.press("Escape");
  await page.keyboard.type(".");
  await expect(page.locator(".topbar")).toBeVisible();
  await expect(page.locator(".prose p")).toHaveText("A quiet morning outside.");
});

test("phone outline, search and focus controls fit and accept immediate typing", async ({browser,baseURL}) => {
  const page = await browser.newPage({baseURL,viewport:{width:375,height:740},isMobile:true,hasTouch:true});
  await openSample(page);
  await page.getByRole("button",{name:"Outline",exact:true}).tap();
  await expect(page.getByRole("button",{name:"Move Math down"})).toBeHidden();
  await page.getByRole("button",{name:"Reorder sections"}).tap();
  await expect(page.getByRole("button",{name:"Move Math down"})).toBeInViewport({ratio:1});
  await page.getByRole("button",{name:"Find in document"}).tap();
  await page.keyboard.type("write");
  await page.getByTitle("Show replacement").tap();
  await expect(page.getByRole("button",{name:"Replace all"})).toBeInViewport({ratio:1});
  await page.getByTitle("Close search").tap();
  await page.getByRole("button",{name:"Wavmo"}).tap();
  await page.getByRole("menuitem",{name:"Focus mode"}).tap();
  await expect(prose(page)).toBeFocused();
  await page.keyboard.type("Hello ");
  await expect(page.locator(".prose h1")).toContainText("Hello Welcome");
  await page.close();
});

test("Escape dismisses a slash menu before exiting focus mode", async ({ page }) => {
  await blankDoc(page);
  await page.getByRole("button", { name: "Focus mode" }).click();
  await page.keyboard.type("/draw");
  await expect(page.locator(".slash-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".slash-menu")).toHaveCount(0);
  await expect(page.locator(".topbar")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator(".topbar")).toBeVisible();
});

test("selecting a diagram keeps the outline and tools anchored to the drawing", async ({page}) => {
  await page.getByRole("button",{name:"Outline",exact:true}).click();
  await page.locator(".section-link").filter({hasText:"Drawings"}).click();
  await page.locator(".drawing-node img").click();
  const tools = page.locator(".drawing-tools");
  await expect(tools).toBeVisible();
  await expect(page.locator(".section-link[aria-current]")).toHaveText("Drawings");
  await expect(page.locator(".word-count")).toHaveText(/^\d+ words$/);
  const center = async (selector: string) => page.locator(selector).evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return bounds.left + bounds.width / 2;
  });
  expect(Math.abs(await center(".drawing-tools") - await center(".drawing-paper"))).toBeLessThan(2);
});
