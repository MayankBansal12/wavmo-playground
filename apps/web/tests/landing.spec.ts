import { expect, test, type Page } from "@playwright/test";

for (const width of [1280, 390]) {
  test(`Start writing opens the editable sample and resumes edits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await expect(page.locator("h1").getByRole("img", { name: "inkwrite" })).toBeVisible();
    const hero = page.locator('section[aria-labelledby="name"]');
    await expect(hero.locator("[data-eyes]")).toHaveCount(1);
    const start = page.getByRole("main").getByRole("link", { name: "start writing" });
    const destination = await start.getAttribute("href");
    expect(["/docs", "/playground"]).toContain(destination);
    await expect(page.locator(`a[href="${destination}"]`)).toHaveCount(3);
    async function startLocally() {
      await start.click();
      if (destination === "/docs") {
        await expect(page.getByRole("textbox", {name:"Email address"})).toBeVisible();
        await expect(page.locator('input[type="password"]')).toHaveCount(0);
        await expect(page.getByRole("link", { name: "Continue with Google" })).toBeVisible();
        await page.getByText("More options").click();
        await expect(page.getByRole("link", {name:"GitHub"})).toBeVisible();
        await expect(page.getByRole("link", {name:"Apple"})).toBeVisible();
        await page.getByRole("link", {name:/Try the playground/}).click();
      }
    }
    await startLocally();
    await expect(page).toHaveURL(/\/playground$/);
    const title = page.locator(".prose h1");
    await expect(title).toHaveText("Welcome to Inkwrite", { timeout: 20000 });
    await expect(page.getByRole("button", { name: "Inkwrite", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Ask Ink" }).locator(".ink-mascot")).toBeVisible();
    await expect(title).toBeInViewport();
    await title.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" today");
    await expect(title).toHaveText("Welcome to Inkwrite today");
    await page.goto("/");
    await startLocally();
    await expect(title).toHaveText("Welcome to Inkwrite today");
  });
}

test("Open in Inkwrite keeps the landing page draft", async ({ page }) => {
  await page.goto("/");
  const draft = page.locator("#your-turn .prose");
  await draft.fill("A note from the landing page", {timeout: 20000});
  await page.getByRole("button", {name:"open in inkwrite"}).click();
  await expect(page).toHaveURL(/\/playground$/);
  await expect(page.locator(".prose")).toHaveText("A note from the landing page");
});


// The landing page (/lp-v0). Run against a production build, for example
// BASE_URL=http://127.0.0.1:3450 npx playwright test tests/landing.spec.ts

const answer = "The lamp is lower and off to the side now, so the light falls on the page, not the screen. It feels like a place I'd want to write again.";

async function writeInLandingDraft(page: Page, text: string) {
  await page.goto("/lp-v0");
  await page.locator("#your-turn textarea:visible, #your-turn .prose:visible").first().click();
  await page.keyboard.type(text);
  // The editor takes over from the plain field without losing a key.
  await page.waitForFunction(() => (window as { __pen?: { live: boolean } }).__pen?.live);
  await expect(page.locator("#your-turn .prose")).toHaveText(text);
}

test("write in the landing draft, then open in inkwrite: same words, same look", async ({ page }) => {
  await writeInLandingDraft(page, "Travel light, write often.");
  await page.getByRole("button", { name: /open in inkwrite/ }).click();
  await page.waitForURL("**/playground");
  const editor = page.locator(".prose");
  await expect(editor).toHaveText("Travel light, write often.");
  await expect(page.locator("[data-theme]").first()).toHaveAttribute("data-theme", "Sepia");
  await expect(editor.locator("p").first()).toHaveCSS("font-family", /Lora/);
  await expect(editor.locator("p").first()).toHaveCSS("font-size", "18px");
});

test("an appearance someone already chose is never changed", async ({ page }) => {
  const chosen = JSON.stringify({ font: "Mono", custom: "", size: 22, spacing: "Loose", width: "Normal", theme: "Dark" });
  await page.goto("/lp-v0");
  await page.evaluate(value => localStorage.setItem("wavmo.appearance", value), chosen);
  await writeInLandingDraft(page, "Mine.");
  await page.getByRole("button", { name: /open in inkwrite/ }).click();
  await page.waitForURL("**/playground");
  await expect(page.locator(".prose")).toHaveText("Mine.");
  expect(await page.evaluate(() => localStorage.getItem("wavmo.appearance"))).toBe(chosen);
  await expect(page.locator("[data-theme]").first()).toHaveAttribute("data-theme", "Dark");
});

test("a second opinion: use this, undo, keep mine, and a reload keeps the decision", async ({ page }) => {
  await page.goto("/lp-v0");
  const card = page.locator("#opinion-player");
  await card.scrollIntoViewIfNeeded();
  await card.getByRole("button", { name: "try it" }).click();
  const paragraph = card.locator(".prose p").first();
  await expect(paragraph).toHaveText(/^So now the lamp is lower/);
  await expect(card.locator(".prose p").last()).toHaveText("Tomorrow, one page.");
  const height = await card.evaluate(node => node.getBoundingClientRect().height);

  await card.getByRole("button", { name: "use this" }).click();
  await expect(paragraph).toHaveText(answer);
  await expect(card.getByRole("status")).toContainText("Used Ink's version.");
  expect(await card.evaluate(node => node.getBoundingClientRect().height)).toBe(height);

  await card.getByRole("button", { name: "undo" }).click();
  await expect(paragraph).toHaveText(/^So now the lamp is lower/);
  await card.getByRole("button", { name: "keep mine" }).click();
  await expect(card.getByRole("status")).toContainText("Kept yours.");
  await expect(paragraph).toHaveText(/^So now the lamp is lower/);

  await page.reload();
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("status")).toContainText("Kept yours.");
  await expect(card.locator(".prose p").first()).toHaveText(/^So now the lamp is lower/);
  await card.getByRole("button", { name: "undo" }).click();
  await card.getByRole("button", { name: "use this" }).click();
  await page.reload();
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".prose p").first()).toHaveText(answer);
  await expect(card.getByRole("status")).toContainText("Used Ink's version.");
});

test("use this keeps edits for undo, and never writes over the visitor's own words", async ({ page }) => {
  await page.goto("/lp-v0");
  const card = page.locator("#opinion-player");
  await card.scrollIntoViewIfNeeded();
  await card.getByRole("button", { name: "try it" }).click();
  const prose = card.locator(".prose");
  await prose.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("My own words.");
  await card.getByRole("button", { name: "use this" }).click();
  await expect(prose.locator("p")).toHaveText([answer, "My own words."]);
  await card.getByRole("button", { name: "undo" }).click();
  await expect(prose.locator("p")).toHaveText(["My own words."]);
});

test("three ways to start switch, toggle off, and step back for the visitor's words", async ({ page }) => {
  await page.goto("/lp-v0");
  const turn = page.locator("#your-turn");
  await turn.scrollIntoViewIfNeeded();
  const editor = turn.locator(".prose");
  const research = turn.getByRole("button", { name: "a research note" });
  const engineering = turn.getByRole("button", { name: "an engineering doc" });
  const journal = turn.getByRole("button", { name: "a journal entry" });
  const box = () => turn.locator(".prose, textarea").first().evaluate(node =>
    Math.round(node.getBoundingClientRect().top - node.closest("section")!.getBoundingClientRect().top));

  await research.click();
  await expect(editor.locator("h3")).toHaveText("A room with an echo");
  await expect(editor.locator(".math-render .katex")).toBeVisible();
  await expect(research).toHaveAttribute("aria-pressed", "true");
  await engineering.click();
  await expect(editor.locator("h3")).toHaveText("A delay you can hear");
  await expect(editor.locator("pre")).toContainText("y[n] = x[n]");
  await journal.click();
  await expect(editor.locator("h3")).toHaveText("The last ferry");
  await journal.click();
  await expect(editor).toHaveText("");
  await expect(journal).toHaveAttribute("aria-pressed", "false");

  // Once the page holds their words, even an edit to a start, the choices
  // step back without moving anything, and return when the page is empty.
  await research.click();
  const top = await box();
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Ours was louder.");
  await expect(research).toBeHidden();
  expect(await box()).toBe(top);
  await expect(editor).toContainText("Ours was louder.");
  await page.reload();
  await turn.scrollIntoViewIfNeeded();
  await expect(turn.locator(".prose")).toContainText("Ours was louder.");
  await expect(research).toBeHidden();
  await turn.locator(".prose").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await expect(research).toBeVisible();
  expect(await box()).toBe(top);
});

test("the public homepage shares a working social preview", async ({ page, request }) => {
  await page.goto("/");
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "inkwrite");
  expect(image).toBe("https://inkwrite.page/lp-v0/opengraph-image.jpg");
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute("content", image!);
  const asset = await request.get(new URL(image!).pathname);
  expect(asset.ok()).toBe(true);
  expect(asset.headers()["content-type"]).toContain("image/jpeg");
});
