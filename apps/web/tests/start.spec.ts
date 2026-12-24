import { expect, test } from "@playwright/test";

test("the workspace opens ready for writing and keeps the first sentence", async ({ page }) => {
  const apiCalls: string[] = [];
  page.on("request", req => {
    if (new URL(req.url()).pathname.startsWith("/api/")) apiCalls.push(req.url());
  });
  await page.goto("/playground?start=blank");
  const editor = page.locator(".prose");
  await expect(editor).toBeFocused();
  await expect(editor).toHaveText("");
  await expect(page.getByRole("button", {name:"Explore sample"})).toBeVisible();
  await page.keyboard.type("Saturdays are for reading.");
  await expect(page.locator(".start-actions")).toHaveCount(0);
  await page.reload();
  await expect(editor).toHaveText("Saturdays are for reading.");
  await expect(editor).toBeFocused();
  await page.keyboard.type(" And writing.");
  await expect(editor).toHaveText("Saturdays are for reading. And writing.");
  expect(apiCalls).toEqual([]);
});

test("journal is a blank-page starter only and its old commands stay literal", async ({page}) => {
  await page.goto("/playground?start=blank");
  await expect(page.locator(".prose")).toBeFocused();
  await page.keyboard.type("/");
  const menu = page.getByRole("listbox");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("option", { name: /Journal entry/i })).toHaveCount(0);
  await page.keyboard.type("journal");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/today");
  await page.keyboard.press("Enter");
  await expect(page.locator(".prose > p")).toHaveText(["/journal", "/today", ""]);
  await expect(page.locator(".prose h2")).toHaveCount(0);
});

test("a new journal entry is dated and ready for the first sentence", async ({page}) => {
  await page.goto("/playground?start=blank");
  await page.getByRole("button",{name:"Journal entry"}).click();
  await page.keyboard.type("An ordinary morning.");
  await expect(page.locator(".prose h2")).toHaveText(await page.evaluate(() => new Date().toLocaleDateString(undefined, {dateStyle:"full"})));
  await expect(page.locator(".prose > p")).toHaveText("An ordinary morning.");
});

test("Draw starts inline, then Escape returns to an empty page", async ({page}) => {
  await page.goto("/playground?start=blank");
  await page.getByRole("button",{name:"Draw",exact:true}).click();
  await expect(page.getByTitle("Pen",{exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawing-node")).toHaveCount(0);
  await expect(page.locator(".prose")).toBeFocused();
  await page.keyboard.type("Hello");
  await expect(page.locator(".prose")).toHaveText("Hello");
});
