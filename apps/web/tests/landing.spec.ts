import { expect, test } from "@playwright/test";

for (const width of [1280, 390]) {
  test(`Start writing opens the editable sample and resumes edits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const start = page.getByRole("main").getByRole("link", { name: "start writing" });
    await expect(page.locator('a[href="/playground"]')).toHaveCount(3);
    await start.click();
    await expect(page).toHaveURL(/\/playground$/);
    const title = page.locator(".prose h1");
    await expect(title).toHaveText("Welcome to Wavmo", { timeout: 20000 });
    await expect(title).toBeInViewport();
    await title.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" today");
    await expect(title).toHaveText("Welcome to Wavmo today");
    await page.goto("/");
    await start.click();
    await expect(title).toHaveText("Welcome to Wavmo today");
  });
}

test("Open in Wavmo keeps the landing page draft", async ({ page }) => {
  await page.goto("/");
  const draft = page.locator("#your-turn .prose");
  await draft.fill("A note from the landing page", {timeout: 20000});
  await page.getByRole("button", {name:"open in wavmo"}).click();
  await expect(page).toHaveURL(/\/playground$/);
  await expect(page.locator(".prose")).toHaveText("A note from the landing page");
});
