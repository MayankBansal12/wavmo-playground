import { expect, test } from "@playwright/test";

test("trying a different writing surface never rewrites the editor or its preferences", async ({ page }) => {
  await page.goto("/playground?start=blank");
  const prose = page.locator(".prose");
  await expect(prose).toBeFocused();
  await page.keyboard.type("Keep this draft.");
  await page.getByRole("button", { name: "Ask Ink", exact: true }).click();
  await page.getByLabel("Message", { exact: true }).fill("Keep this unsent question.");
  await page.reload();
  await expect(prose).toHaveText("Keep this draft.");
  await page.goto("/design");
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await expect(prose.locator("h1")).toHaveText("A room with an echo");
  await prose.locator("h1").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" revisited");
  await page.getByTitle("Writing appearance").click();
  await page.getByRole("button", { name: "Dark" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".study")).toHaveAttribute("data-theme", "Dark");
  await page.getByRole("button", { name: "Journal", exact: true }).click();
  await expect(prose.locator("h1")).toHaveText("The last ferry");
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await expect(prose.locator("h1")).toHaveText("A room with an echo revisited");
  await page.getByRole("button", { name: "Reset example" }).click();
  await expect(prose.locator("h1")).toHaveText("A room with an echo");
  await page.getByTitle("Return to Inkwrite").click();
  const start = page.getByRole("main").getByRole("link", { name: "start writing" });
  const cloud = (await start.getAttribute("href")) === "/docs";
  await start.click();
  if (cloud) await page.getByRole("link", { name: /Try the playground/ }).click();
  await expect(page).toHaveURL(/\/playground$/);
  await expect(page.locator(".app")).toHaveAttribute("data-theme", "Light");
  await expect(prose).toHaveText("Keep this draft.");
  await page.getByRole("button", { name: "Ask Ink", exact: true }).click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Keep this unsent question.");
});

test("narrow screens can explore each example and return to writing with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/design");
  await page.getByRole("button", { name: "Lora" }).click();
  await expect(page.locator(".type-study h1")).toHaveCSS("font-family", /Lora/);
  for (const label of ["Color", "Research", "Engineering", "Drawing", "Blank page"]) {
    const button = page.getByRole("button", { name: label, exact: true });
    await button.click();
    await expect(button).toBeInViewport({ratio: 0.99});
    if (label !== "Color") await expect(page.locator(".prose")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  }
  await page.getByRole("button", { name: "Journal entry" }).click();
  await page.keyboard.type("The first line");
  await expect(page.locator(".prose p")).toHaveText("The first line");
});

test("the example index and document outline both keep drawing tools under the diagram", async ({page}) => {
  await page.goto("/design");
  await page.getByRole("button", {name:"Drawing", exact:true}).click();
  await page.getByRole("button", {name:"Outline", exact:true}).click();
  await page.locator(".drawing-node img").click();
  const center = (selector:string) => page.locator(selector).evaluate(node => {
    const { x, width } = node.getBoundingClientRect();
    return x + width / 2;
  });
  await expect.poll(async () => Math.abs(await center(".drawing-paper") - await center(".drawing-tools"))).toBeLessThan(2);
});

for (const width of [1280, 375]) {
  test(`formatting keeps the selected passage anchored at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height:760});
    await page.goto("/playground?start=blank");
    await page.getByRole("button", { name:"Explore sample" }).click();
    const sentence = page.locator(".prose > p").first();
    await sentence.dblclick();
    const selected = await page.evaluate(() => getSelection()!.toString());
    const original = (await sentence.boundingBox())!.y;
    const tools = page.locator(".bubble");
    const pin = page.getByRole("button", {name:"Format",exact:true});
    for (const pinned of [false,true,false]) {
      if (pinned !== (await pin.getAttribute("aria-pressed") === "true")) await pin.click();
      await expect(tools).toBeVisible();
      expect((await sentence.boundingBox())!.y).toBe(original);
      expect(await page.evaluate(() => getSelection()!.toString())).toBe(selected);
      const bar = (await tools.boundingBox())!;
      expect(bar.y > original + (await sentence.boundingBox())!.height || bar.y + bar.height < original).toBe(true);
    }
    await page.keyboard.press("Control+a");
    await expect(tools).toBeVisible();
    await expect(page.getByTitle("Font and size")).toBeVisible();
  });
}

test("the first available canvas accepts a stroke and keeps tools beside the drawing", async ({page}) => {
  await page.setViewportSize({width:390, height:844});
  await page.goto("/playground?start=blank");
  await page.getByRole("button",{name:"Draw",exact:true}).click();
  const paper = page.locator(".drawing-paper");
  await expect(paper).toBeVisible();
  const area = (await paper.boundingBox())!;
  await page.mouse.move(area.x+40, area.y+50);
  await page.mouse.down();
  await page.mouse.move(area.x+120, area.y+80, {steps:4});
  await page.mouse.up();
  const dock = page.locator(".drawing-tools");
  const bounds=(await dock.boundingBox())!;
  expect(Math.abs(bounds.y+ bounds.height-area.y)).toBeLessThan(18);
  await page.getByTitle("Expand drawing").click();
  await expect(dock).toBeInViewport({ratio:.99});
  await page.getByTitle("Back to writing").click();
  await expect(page.locator(".drawing-node img")).toBeVisible();
});

test("drawing during a delayed canvas download preserves the entire gesture", async ({page}) => {
  await page.goto("/playground?start=blank");
  await expect(page.locator(".prose")).toBeFocused();
  let unblock!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  await page.route("**/*.js*", async route => {
    await gate;
    await route.continue();
  });
  await page.getByRole("button",{name:"Draw",exact:true}).click();
  const ink = page.locator(".first-stroke");
  const box = (await ink.boundingBox())!;
  await page.mouse.move(box.x+24,box.y+54);
  await page.mouse.down();
  await page.mouse.move(box.x+130,box.y+130,{steps:6});
  await expect(ink.locator("polyline")).toBeVisible();
  unblock();
  await expect(page.locator(".drawing-paper")).toBeVisible();
  await page.mouse.move(box.x+260,box.y+45,{steps:8});
  await page.mouse.up();
  await expect(ink).toHaveCount(0);
  await page.getByTitle("Back to writing").click();
  const result = page.locator(".drawing-node img");
  await expect(result).toBeVisible();
  const svg = decodeURIComponent((await result.getAttribute("src"))!);
  expect(Number(svg.match(/width="([\d.]+)"/)?.[1])).toBeGreaterThan(230);
  await page.reload();
  await expect(result).toBeVisible();
});

test("finding words keeps the same line in place and clears the tray on a short phone", async ({page}) => {
  await page.setViewportSize({width:360,height:460});
  await page.goto("/playground?start=blank");
  await page.getByText("Explore sample").click();
  const line = page.locator(".prose h1").first();
  const y = (await line.boundingBox())!.y;
  await page.keyboard.press("Control+f");
  await expect(page.getByLabel("Find text")).toBeFocused();
  expect((await line.boundingBox())!.y).toBeCloseTo(y, 0);
  await page.getByLabel("Find text").fill("drawings");
  await page.getByTitle("Show replacement").click();
  const hit = page.locator(".find-hit.current").first();
  await expect(hit).toBeInViewport({ratio:1});
  await expect.poll(async () => {
    const mark = (await hit.boundingBox())!;
    return mark.y + mark.height < (await page.locator(".find").boundingBox())!.y;
  }).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".prose")).toBeFocused();
  expect((await line.boundingBox())!.y).toBeCloseTo(y,0);
});
