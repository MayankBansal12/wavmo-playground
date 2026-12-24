import { test, expect, type Page, type Locator } from "@playwright/test";

const prose = (p: Page) => p.locator(".prose");
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const image = (p: Page) => p.locator(".photo-frame");
const paragraph = (p: Page) => prose(p).locator(":scope > p");

async function boundsOf(element: Locator) {
  const box = await element.boundingBox();
  if (!box) throw new Error("Expected a visible " + element.toString());
  return box;
}

async function insert(p: Page, width = 900, height = 530, caption = "") {
  await p.evaluate(
    async ({ width, height, caption }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.fillStyle = "#ea7";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#245";
      ctx.fillRect(width / 2, 0, width / 2, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      if (!blob) throw new Error("Could not prepare the test image");
      const data = new DataTransfer();
      data.items.add(new File([blob], "horizon.png", { type: "image/png" }));
      document
        .querySelector(".prose")
        ?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      if (caption) document.execCommand("insertText", false, caption);
    },
    { width, height, caption },
  );
  await expect(image(p)).toBeVisible();
}

async function drag(p: Page, handle: Locator, dx: number, dy = 0) {
  const box = await boundsOf(handle);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + dx, y + dy, { steps: 8 });
  await p.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/playground?start=blank");
  await expect(prose(page)).toBeFocused();
});

test("Backspace joins a quote internally and unwraps its first paragraph separately", async ({ page: p }) => {
  const k = p.keyboard;
  await k.type("Outside");
  await k.press("Enter");
  await k.type("> One");
  await k.press("Enter");
  await k.type("two");
  await k.press("Enter");
  await k.type("three");
  await k.press("ArrowUp");
  await k.press("Home");
  await k.press("Backspace");
  const lines = prose(p).locator("blockquote p");
  await expect(lines).toHaveText(["Onetwo", "three"]);
  await k.type(" ");
  await expect(lines.first()).toHaveText("One two");
  await k.press("Home");
  await k.press("Backspace");
  await expect(lines).toHaveText(["three"]);
  await expect(paragraph(p).first()).toHaveText("Outside");
  await expect(paragraph(p).nth(1)).toHaveText("One two");
});

test("quote flow keeps soft breaks and exits once without adding a blank paragraph", async ({ page: p }) => {
  const k = p.keyboard;
  await k.type("> ");
  await k.press("Backspace");
  await expect(prose(p)).toHaveText("");
  await expect(paragraph(p)).toHaveCount(1);
  await k.type("/quote");
  await k.press("Enter");
  await k.type("One");
  await k.press("Shift+Enter");
  await k.press("Shift+Enter");
  await k.type("Two");
  await k.press("Enter");
  await k.type("Three");
  await k.press("Enter");
  await k.press("Enter");
  await k.type("Outside.");
  await expect(prose(p).locator("blockquote p")).toHaveCount(2);
  await expect(prose(p).locator("blockquote br")).toHaveCount(2);
  await expect(paragraph(p)).toHaveText(["Outside."]);
  await k.press("Home");
  await k.press("Backspace");
  await expect(paragraph(p)).toHaveText(["Outside."]);
  await expect(prose(p).locator(".join-hint")).toBeVisible();
  await k.press("Backspace");
  await expect(prose(p).locator("blockquote p").last()).toHaveText("ThreeOutside.");
  await k.press("Control+z");
  await k.press("ArrowLeft");
  await k.type("!");
  await expect(prose(p).locator("blockquote p").last()).toHaveText("Three!");
  await p.reload();
  await expect(prose(p).locator("blockquote p").last()).toHaveText("Three!");
});

test("code keeps indentation and blank lines, exits cleanly and never absorbs prose", async ({ page: p }) => {
  const k = p.keyboard;
  await k.type("/code");
  await k.press("Enter");
  await k.insertText("    test()");
  await k.press("Enter");
  await k.type("next()");
  const code = prose(p).locator(".code-node code");
  await expect(code).toHaveText("    test()\n    next()", { useInnerText: false });
  expect(await code.textContent()).toBe("    test()\n    next()");
  for (let i = 0; i < 4; i++) await k.press("Shift+Enter");
  await k.type("last()");
  expect((await code.textContent())?.split("\n")).toHaveLength(6);
  await k.press("Enter");
  await k.press("Enter");
  await k.press("Enter");
  await k.type("Results.");
  expect(await code.textContent()).toMatch(/last\(\)$/);
  await expect(paragraph(p)).toHaveText(["Results."]);
  await k.press("Home");
  await k.press("Backspace");
  await expect(prose(p).locator(".join-hint")).toBeVisible();
  await k.press("ArrowLeft");
  await k.type(";");
  await expect(paragraph(p)).toHaveText(["Results."]);
  expect(await code.textContent()).toMatch(/last\(\);$/);
  await k.press("Control+Enter");
  await k.type("First.");
  await expect(paragraph(p)).toHaveText(["First.", "Results."]);
});

for (const reverse of [false, true]) {
  test(
    (reverse ? "Delete" : "Backspace") + " selects the image before removal and typing keeps it",
    async ({ page: p }) => {
      const k = p.keyboard;
      await k.type("Before");
      await k.press("Enter");
      await insert(p);
      await k.type("After");
      if (reverse) {
        await paragraph(p).first().click();
        await k.press("End");
      } else await k.press("Home");
      const key = reverse ? "Delete" : "Backspace";
      await k.press(key);
      await expect(button(p, "Crop image")).toBeVisible();
      await k.type("Between");
      await expect(image(p)).toBeVisible();
      await expect(paragraph(p)).toHaveText(["Before", "Between", "After"]);
      await k.press("Home");
      await k.press("Backspace");
      await k.press("Backspace");
      await expect(image(p)).toHaveCount(0);
      await k.press("Control+z");
      await expect(image(p)).toBeVisible();
    },
  );
}

test("resizing and cropping are separate undo steps, and HTML uses the saved crop", async ({ page: p }) => {
  await insert(p);
  const frame = image(p);
  const source = await frame.locator("img").getAttribute("src");
  await frame.click();
  const original = await boundsOf(frame);
  await drag(p, button(p, "Resize image right"), -100);
  const resized = await boundsOf(frame);
  expect(resized.width).toBeCloseTo(original.width - 200, -1);
  await button(p, "Crop image").click();
  expect((await boundsOf(frame)).width).toBeCloseTo(resized.width);
  expect((await boundsOf(frame)).height).toBeCloseTo(resized.height);
  await button(p, "1:1").click();
  await p.keyboard.press("Escape");
  const square = await boundsOf(frame);
  expect(square.width).toBeCloseTo(square.height);
  expect(square.width).toBeCloseTo(resized.height, 0);
  await p.keyboard.press("Control+z");
  await expect.poll(async () => (await boundsOf(frame)).height).toBeCloseTo(resized.height);
  await p.keyboard.press("Control+z");
  await expect.poll(async () => (await boundsOf(frame)).width).toBeCloseTo(original.width);
  for (let i = 0; i < 2; i++) await p.keyboard.press("Control+Shift+z");
  await p.reload();
  await expect(frame).toBeVisible();
  expect((await boundsOf(frame)).height).toBeCloseTo(square.height);
  await button(p, "Inkwrite").click();
  const download = p.waitForEvent("download");
  await p.getByRole("menuitem", { name: "Download HTML" }).click();
  const exported = await p.context().newPage();
  const file = test.info().outputPath("cropped.html");
  await (await download).saveAs(file);
  await exported.goto("file://" + file);
  const figure = exported.locator("figure.image");
  if (!source) throw new Error("Missing image source");
  await expect(figure.locator("img")).not.toHaveAttribute("src", source);
  expect(await figure.locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(530);
  const result = await boundsOf(figure);
  expect(result.width).toBeCloseTo(result.height);
  await exported.close();
  await frame.click();
  await button(p, "Crop image").click();
  await button(p, "Reset crop").click();
  await button(p, "Back to image").click();
  expect((await boundsOf(frame)).height).toBeCloseTo(resized.height);
});

test("free crop can be moved, and a click back in the paragraph commits it", async ({ page: p }) => {
  await insert(p);
  await p.keyboard.type("The view.");
  await image(p).click();
  await button(p, "Crop image").click();
  await drag(p, button(p, "Crop top left"), 110, 65);
  const region = p.locator(".crop-mask");
  const first = await boundsOf(region);
  await drag(p, region, -40, -15);
  const next = await boundsOf(region);
  expect(next.x).toBeCloseTo(first.x - 40, 0);
  await paragraph(p).last().click();
  await p.keyboard.press("End");
  await p.keyboard.type(" Caption.");
  await expect(paragraph(p).last()).toHaveText("The view. Caption.");
  await expect(region).toHaveCount(0);
  await image(p).click();
  await button(p, "Crop image").click();
  expect((await boundsOf(region)).x).toBeCloseTo(next.x, 0);
});

test("a tall image inserted deep in the draft leaves the caret on screen", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 720 });
  await p.keyboard.insertText("The long paragraph before the illustration. ".repeat(110));
  await p.keyboard.press("Enter");
  await insert(p, 900, 2400);
  await expect(paragraph(p).last()).toBeInViewport({ ratio: 1 });
  expect((await boundsOf(image(p))).height).toBeLessThan(500);
  await p.keyboard.type("Continued.");
  await expect(paragraph(p).last()).toHaveText("Continued.");
  await expect(paragraph(p).last()).toBeInViewport({ ratio: 1 });
});

test("fast typing while an image loads and image selection leave the next paragraph intact", async ({
  page: p,
}) => {
  await p.keyboard.type("The view");
  await p.keyboard.press("Enter");
  await insert(p, 900, 530, "Caption already started.");
  await expect(paragraph(p)).toHaveText(["The view", "Caption already started."]);
  const y = async () => (await boundsOf(paragraph(p).last())).y;
  const original = await y();
  await image(p).click();
  await expect(button(p, "Crop image")).toBeVisible();
  expect(await y()).toBe(original);
  await p.keyboard.press("ArrowRight");
  await expect(button(p, "Crop image")).toHaveCount(0);
  expect(await y()).toBe(original);
  await p.keyboard.press("ArrowLeft");
  await expect(button(p, "Crop image")).toBeVisible();
  expect(await y()).toBe(original);
});

test("a deliberate second Backspace joins plain text to code and the merge undoes as one step", async ({
  page: p,
}) => {
  await p.keyboard.type("/code");
  await p.keyboard.press("Enter");
  await p.keyboard.type("call()");
  await p.keyboard.press("Control+Enter");
  await p.keyboard.type(";");
  await p.keyboard.press("Home");
  await p.keyboard.press("Backspace");
  await expect(prose(p).locator(".join-hint")).toBeVisible();
  await p.keyboard.press("Backspace");
  await expect(prose(p).locator(".code-node code")).toHaveText("call();");
  await p.keyboard.press("Control+z");
  await expect(paragraph(p)).toHaveText([";"]);
  await expect(prose(p).locator(".code-node code")).toHaveText("call()");
});

test("moving up a long listing keeps the active line below its controls", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 490 });
  await p.keyboard.type("/code");
  await p.keyboard.press("Enter");
  await p.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", Array.from({ length: 60 }, (_, i) => "const item" + i + " = x*y").join("\n"));
    document
      .querySelector(".prose")
      ?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(p.locator(".code-node code span")).toHaveCount(0);
  for (let i = 0; i < 35; i++) await p.keyboard.press("ArrowUp");
  await expect
    .poll(() =>
      p.evaluate(() => {
        const line = getSelection()?.getRangeAt(0).getBoundingClientRect();
        const tools = document.querySelector(".code-tools")?.getBoundingClientRect();
        return !!line && !!tools && line.top > tools.bottom && line.bottom < innerHeight;
      }),
    )
    .toBe(true);
  await p.keyboard.insertText(" + y".repeat(40));
  const height = async () => (await boundsOf(p.locator(".code-node pre"))).height;
  const initial = await height();
  await button(p, "Wrap lines").click();
  await expect.poll(height).toBeLessThan(initial);
  await button(p, "Wrap lines").click();
  await expect.poll(height).toBeCloseTo(initial);
});

test("touch resizing and square crop leave the preceding sentence accessible", async ({ browser, baseURL }) => {
  const p = await browser.newPage({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 720 },
  });
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused();
  await p.keyboard.type("This line should always stay readable above the photograph.");
  await p.keyboard.press("Enter");
  await insert(p);
  const before = await boundsOf(image(p));
  await image(p).tap();
  expect((await boundsOf(image(p))).y).toBe(before.y);
  const row = await boundsOf(paragraph(p).first());
  const tools = await boundsOf(p.locator(".photo-tools"));
  expect(tools.y).toBeGreaterThanOrEqual(row.y + row.height - 3);
  const grip = await boundsOf(button(p, "Resize image right"));
  const session = await p.context().newCDPSession(p);
  const point = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ ...point, x: point.x - 40 }],
  });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => (await boundsOf(image(p))).width).toBeCloseTo(before.width - 80, -1);
  await button(p, "Crop image").tap();
  await button(p, "1:1").tap();
  await expect(button(p, "1:1")).toHaveAttribute("aria-pressed", "true");
  await button(p, "Back to image").tap();
  const square = await boundsOf(image(p));
  expect(square.width).toBeCloseTo(square.height);
  await p.close();
});

test("forward Delete protects the following prose and empty code returns just one writing line", async ({
  page: p,
}) => {
  const key = (name: string) => p.keyboard.press(name);
  await p.keyboard.type("/code");
  await key("Enter");
  await key("Backspace");
  await expect(paragraph(p)).toHaveCount(1);
  for (const [start, target] of [
    ["> ", "blockquote p"],
    ["/code", ".code-node code"],
  ]) {
    await p.keyboard.type(start);
    if (start === "/code") await key("Enter");
    await p.keyboard.type("Inside.");
    await key("Control+Enter");
    await p.keyboard.type("Outside.");
    await key("Home");
    await key("ArrowLeft");
    await key("Delete");
    await expect(prose(p).locator(".join-hint")).toHaveText("Outside.");
    await expect(prose(p).locator(target)).toHaveText("Inside.");
    await key("Delete");
    await expect(prose(p).locator(target)).toHaveText("Inside.Outside.");
    await key("Control+z");
    await expect(prose(p).locator(target)).toHaveText("Inside.");
    await key("Control+End");
    await key("Enter");
  }
});

test("multiline direct input in code preserves every line and the caret", async ({ page: p }) => {
  await p.keyboard.type("/code");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("a\nb\nc");
  await p.keyboard.press("ArrowUp");
  await p.keyboard.type("!");
  expect(await p.locator(".code-node code").textContent()).toBe("a\nb!\nc");
});

test("unwrapped code returns to the left edge for a short line and remembers Wrap per block", async ({
  page: p,
}) => {
  await p.keyboard.type("/code");
  await p.keyboard.press("Enter");
  await button(p, "Wrap lines").click();
  const pre = p.locator(".code-node pre").first();
  await p.keyboard.insertText("curl https://example.test/" + "some/".repeat(48));
  await expect.poll(() => pre.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
  await p.keyboard.press("Enter");
  await p.keyboard.type("echo done");
  await p.keyboard.press("Control+Enter");
  await expect.poll(() => pre.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(pre).toHaveAttribute("data-right", "");
  await p.keyboard.type("/code");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Second");
  await p.reload();
  await expect(button(p, "Wrap lines").first()).toHaveAttribute("aria-pressed", "false");
  await expect(button(p, "Wrap lines").last()).toHaveAttribute("aria-pressed", "true");
});

for (const code of [false, true]) {
  test(
    "Delete in prose above " + (code ? "code" : "a quote") + " requires intent and preserves line breaks",
    async ({ page: p }) => {
      const k = p.keyboard;
      await k.type("Before.");
      await k.press("Enter");
      await k.type(code ? "/code" : "> ");
      if (code) await k.press("Enter");
      await k.type("One.");
      await k.press("Enter");
      await k.type("Two.");
      await k.press("Control+Home");
      await k.press("End");
      await k.press("Delete");
      const block = prose(p).locator(code ? ".code-node code" : "blockquote");
      await expect(block).toContainText("One.");
      await expect(prose(p).locator(".join-hint")).toHaveText("Before.");
      await k.press("Delete");
      await expect(paragraph(p).first()).toHaveText("Before.One.");
      await expect(block).toHaveText("Two.");
      await k.press("Control+z");
      await expect(block).toContainText("One.");
      await expect(paragraph(p).first()).toHaveText("Before.");
    },
  );
}

test("an image can be resized and cropped using only the keyboard", async ({ page: p }) => {
  await insert(p);
  const k = p.keyboard;
  await k.press("Tab");
  await expect(button(p, "Edit image horizon")).toBeFocused();
  await k.press("Enter");
  const width = p.getByLabel("Image width");
  await expect(width).toBeFocused();
  await k.press("ArrowUp");
  await expect(width).toHaveValue("75");
  await k.press("ArrowUp");
  await expect(width).toHaveValue("50");
  await k.press("Tab");
  await expect(p.getByLabel("Image height")).toBeFocused();
  for (let i = 0; i < 4; i++) await k.press("Tab");
  await expect(button(p, "Crop image")).toBeFocused();
  await k.press("Enter");
  await expect(button(p, "1:1")).toBeFocused();
  await k.press("Space");
  await expect(button(p, "1:1")).toHaveAttribute("aria-pressed", "true");
  await k.press("Escape");
  await k.press("Escape");
  await k.type("Continued.");
  await expect(paragraph(p).last()).toHaveText("Continued.");
});

test("ArrowUp reveals a tall figure in stages while keeping its caption visible", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 720 });
  await p.keyboard.insertText("Walked down the path. ".repeat(130));
  await p.keyboard.press("Enter");
  await insert(p, 900, 2400);
  await p.keyboard.type("Caption.");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("In the valley below. ".repeat(130));
  const caption = paragraph(p).nth(1);
  await caption.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await caption.click();
  await p.keyboard.press("Home");
  const scroll = () => p.locator(".write-pane").evaluate((el) => el.scrollTop);
  const start = await scroll();
  await p.keyboard.press("ArrowUp");
  await expect(button(p, "Crop image")).toBeVisible();
  await expect(caption).toBeInViewport({ ratio: 1 });
  await expect(button(p, "Resize image right")).toBeInViewport({ ratio: 1 });
  expect(start - (await scroll())).toBeLessThan((await boundsOf(image(p))).height * 0.85);
  await p.keyboard.press("ArrowUp");
  await expect(button(p, "Crop image")).toHaveCount(0);
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("End");
  await p.keyboard.type(" Back.");
  await expect(caption).toHaveText("Caption. Back.");
});

test("Tab in a long draft indents locally and only reaches an adjacent image", async ({ page: p }) => {
  const k = p.keyboard;
  await k.type("Beginning.");
  await k.press("Tab");
  await k.type("Next.");
  expect(await paragraph(p).first().textContent()).toBe("Beginning.\tNext.");
  await k.press("Enter");
  await insert(p);
  for (let i = 0; i < 30; i++) {
    await k.insertText("Passing hill number " + i + ".");
    await k.press("Enter");
  }
  const second = p.locator(".photo-frame").nth(1);
  // Allow Chrome to enable file chooser interception before Enter opens it.
  const chooser = p.waitForEvent("filechooser");
  await k.type("/image");
  await expect(p.getByRole("option", { name: "Image" })).toBeVisible();
  await k.press("Enter");
  const src = await image(p).first().locator("img").getAttribute("src");
  await (await chooser).setFiles({
    name: "sunset.png",
    mimeType: "image/png",
    buffer: Buffer.from(src?.split(",")[1] ?? "", "base64"),
  });
  await expect(second).toBeVisible();
  await k.type("Caption.");
  await k.press("Home");
  await k.press("Tab");
  await expect(button(p, "Edit image sunset")).toBeFocused();
  await k.type("Last ");
  await expect(paragraph(p).last()).toHaveText("Last Caption.");
  await k.press("Home");
  await k.press("ArrowUp");
  await k.press("ArrowUp");
  await k.press("End");
  await k.press("Tab");
  await expect(button(p, "Edit image sunset")).toBeFocused();
  await k.press("Enter");
  await expect(p.getByLabel("Image width")).toBeFocused();
  await k.press("Escape");
  await k.type(" Added.");
  await expect(paragraph(p).nth(30)).toHaveText("Passing hill number 29. Added.");
  const line = paragraph(p).nth(16);
  await line.click();
  await k.press("Home");
  const y = (await boundsOf(line)).y;
  await k.press("Tab");
  await expect(prose(p)).toBeFocused();
  expect((await boundsOf(line)).y).toBe(y);
  await k.press("Shift+Tab");
  await k.type("Middle. ");
  expect(await line.textContent()).toBe("Middle. Passing hill number 15.");
});

test("a code line loses only its leading indentation when joined as prose", async ({ page: p }) => {
  const k = p.keyboard;
  await k.type("Call:");
  await k.press("Enter");
  await k.type("/code");
  await k.press("Enter");
  await k.insertText("    run()\n    wait()");
  await k.press("Control+Home");
  await k.press("End");
  await k.press("Delete");
  await k.press("Delete");
  expect(await paragraph(p).first().textContent()).toBe("Call: run()");
  expect(await p.locator(".code-node code").textContent()).toBe("    wait()");
  await k.press("Control+z");
  expect(await p.locator(".code-node code").textContent()).toBe("    run()\n    wait()");
});

test("Shift+Tab stays in prose unless explicitly preceded by Escape", async ({ page: p }) => {
  const k = p.keyboard;
  await k.type("Plain line.");
  await k.press("Shift+Tab");
  await k.type("more");
  await expect(paragraph(p)).toHaveText("Plain line.more");
  await k.press("Escape");
  await k.press("Shift+Tab");
  await expect(prose(p)).not.toBeFocused();
  await k.press("Tab");
  await expect(prose(p)).toBeFocused();
  await k.type("words");
  await expect(paragraph(p)).toHaveText("Plain line.morewords");
});
test("a second Tab indents a caption without opening the image", async ({ page: p }) => {
  await insert(p);
  const k = p.keyboard;
  await k.type("Caption");
  await k.press("Home");
  await k.press("Tab");
  await expect(button(p, "Edit image horizon")).toBeFocused();
  await k.press("Tab");
  await expect(prose(p)).toBeFocused();
  await k.type("A ");
  expect(await paragraph(p).last().textContent()).toBe("\tA Caption");
  await k.press("Shift+Tab");
  expect(await paragraph(p).last().textContent()).toBe("A Caption");
  await expect(button(p, "Crop image")).toHaveCount(0);
});

test("height grips reframe without distortion and corners scale the frame proportionally", async ({ page: p }) => {
  await insert(p);
  const frame = image(p);
  await frame.click();
  const start = await boundsOf(frame);
  await drag(p, button(p, "Resize image bottom"), 0, -70);
  const shorter = await boundsOf(frame);
  expect(shorter.width).toBeCloseTo(start.width);
  expect(shorter.height).toBeCloseTo(start.height - 70, 0);
  await drag(p, button(p, "Resize image top"), 0, -30);
  const taller = await boundsOf(frame);
  expect(taller.height).toBeCloseTo(shorter.height + 30, 0);
  await drag(p, button(p, "Resize image bottom right"), 0, -80);
  const scaled = await boundsOf(frame);
  expect(scaled.width).toBeLessThan(taller.width);
  expect(scaled.width / scaled.height).toBeCloseTo(taller.width / taller.height);
  const pixels = await boundsOf(frame.locator("img"));
  expect(pixels.width / pixels.height).toBeCloseTo(900 / 530);
  await p.keyboard.press("Control+z");
  expect((await boundsOf(frame)).height).toBeCloseTo(taller.height, 0);
  await p.keyboard.press("Control+Shift+z");
  await p.reload();
  await expect(frame).toBeVisible();
  expect((await boundsOf(frame)).height).toBeCloseTo(scaled.height, 0);
  await p.setViewportSize({ width: 375, height: 660 });
  const phone = await boundsOf(frame);
  expect(phone.width / phone.height).toBeCloseTo(scaled.width / scaled.height);
});

test("height field cancels on Escape and auto height recovers the previous manual crop", async ({ page: p }) => {
  await insert(p);
  await image(p).click();
  await button(p, "Crop image").click();
  await button(p, "1:1").click();
  await button(p, "Back to image").click();
  const square = await boundsOf(image(p));
  const height = p.getByLabel("Image height", { exact: true });
  await height.fill("250");
  await height.press("Escape");
  expect((await boundsOf(image(p))).height).toBeCloseTo(square.height);
  await height.fill("500");
  await height.press("Enter");
  const tall = await boundsOf(image(p));
  expect(tall.width).toBeCloseTo(square.width);
  expect(tall.height).toBeCloseTo(500, 0);
  await button(p, "Restore automatic height").click();
  expect((await boundsOf(image(p))).height).toBeCloseTo(square.height);
  await button(p, "Resize image bottom").press("Shift+ArrowUp");
  expect((await boundsOf(image(p))).height).toBeCloseTo(Math.round(square.height) - 5, 0);
});

test("touch height drag commits once and exports the visible frame", async ({ browser, baseURL }) => {
  const p = await browser.newPage({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 720 },
  });
  await p.goto("/playground?start=blank");
  await expect(prose(p)).toBeFocused();
  await insert(p);
  await image(p).tap();
  const start = await boundsOf(image(p));
  const grip = await boundsOf(button(p, "Resize image bottom"));
  const session = await p.context().newCDPSession(p);
  const point = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ ...point, y: point.y - 60 }],
  });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const result = await boundsOf(image(p));
  expect(result.width).toBeCloseTo(start.width);
  expect(result.height).toBeCloseTo(start.height - 60, 0);
  await p.keyboard.press("Control+z");
  expect((await boundsOf(image(p))).height).toBeCloseTo(start.height, 0);
  await p.keyboard.press("Control+Shift+z");
  await button(p, "Inkwrite").tap();
  const download = p.waitForEvent("download");
  await p.getByRole("menuitem", { name: "Download HTML" }).tap();
  const file = test.info().outputPath("reframed.html");
  await (await download).saveAs(file);
  await p.goto("file://" + file);
  const pixelRatio = await p
    .locator("figure.image img")
    .evaluate((el) => (el instanceof HTMLImageElement ? el.naturalWidth / el.naturalHeight : 0));
  expect(pixelRatio).toBeCloseTo(result.width / result.height, 1);
  await p.close();
});
