import { expect, test } from "@playwright/test";

test("Google sign-in starts a protected login for the shared document", async ({ page }) => {
  await page.goto("/docs/sharedexample");
  test.skip(
    (await page.getByText(/Cloud sign-in isn’t configured/).count()) > 0,
    "Cloud authentication is disabled",
  );
  const google = page.getByRole("link", { name: "Continue with Google" });
  const href = "/sign-in?provider=GoogleOAuth&next=/docs/sharedexample";
  await expect(google).toHaveAttribute("href", href);
  const response = await page.request.get(href, { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  const redirect = new URL(response.headers().location);
  expect(redirect.origin).toBe("https://api.workos.com");
  expect(redirect.searchParams.get("provider")).toBe("GoogleOAuth");
  expect(redirect.searchParams.get("code_challenge_method")).toBe("S256");
  expect(redirect.searchParams.has("state")).toBe(true);
  expect(response.headers()["set-cookie"]?.includes("ink-login=")).toBe(true);
});

test("a magic link works on initial load and in an already open sign-in tab", async ({ page }) => {
  await page.goto("/");
  const start = page.getByRole("main").getByRole("link", { name: "start writing" });
  test.skip((await start.getAttribute("href")) !== "/docs", "Cloud authentication is disabled");
  const path = "/docs/sharedexample";
  const confirm = page.getByRole("heading", { name: "Continue to Inkwrite" });
  await page.goto(path + "#continue=first");
  await expect(confirm).toBeVisible();
  await expect(page).toHaveURL(path);
  await page.getByRole("button", { name: "Use another email" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await page.goto(path + "#continue=second");
  await expect(confirm).toBeVisible();
  await expect(page).toHaveURL(path);
});

for (const [device, userAgent, second, more] of [
  ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "Apple", "GitHub"],
  ["Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Apple", "GitHub"],
]) {
  test.describe(device, () => {
    test.use({
      userAgent,
      viewport: device === "iPhone" ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    });
    test("keeps email and all social providers available for a shared link", async ({ page, context }) => {
      const path = "/docs/sharedexample";
      await page.goto(path);
      test.skip(
        (await page.getByText(/Cloud sign-in isn’t configured/).count()) > 0,
        "Cloud authentication is disabled",
      );
      const visible = page.getByRole("link", { name: /^Continue with/ });
      await expect(visible).toHaveText(["Continue with Google", "Continue with " + second]);
      await expect(page.getByLabel("Email address")).toBeVisible();
      await page.getByText("More options").press("Enter");
      await expect(visible).toHaveCount(3);
      await expect(visible.last()).toHaveAttribute(
        "href",
        "/sign-in?provider=" + more + "OAuth&next=" + path,
      );

      // A returning visitor can have used the provider under More options.
      const preference = { name: "ink-last-method", url: new URL(page.url()).origin, httpOnly: true };
      await context.addCookies([{ ...preference, value: more + "OAuth" }]);
      await page.reload();
      await expect(visible.first()).toHaveAccessibleName("Continue with Google");
      await expect(visible.nth(1)).toHaveAccessibleName("Continue with Apple");
      await page.getByText("More options").press("Enter");
      await expect(visible.last()).toHaveAccessibleDescription("Last used");
      await context.addCookies([{ ...preference, value: "email" }]);
      await page.reload();
      await expect(page.locator(".welcome-body a, .welcome-body input").first()).toHaveAccessibleName(
        "Email address",
      );
      await expect(page.getByRole("button", { name: "Continue with email" })).toHaveAccessibleDescription(
        "Last used",
      );
      await expect(visible).toHaveText(["Continue with Google", "Continue with " + second]);
    });
  });
}
