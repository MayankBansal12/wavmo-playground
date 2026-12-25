// Opt-in live integration test for an isolated development deployment.
// Never send synthetic sessions to remote or caller-supplied hosts.
import { WorkOS } from "@workos-inc/node";
import { chromium, expect } from "@playwright/test";
const env = process.env;
const port = Number(env.INKWRITE_TEST_PORT || 3001);
if (
  !env.CONVEX_DEPLOYMENT?.startsWith("dev:") ||
  !env.WORKOS_API_KEY?.startsWith("sk_test_") ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
)
  throw new Error("Use only a development Convex project and a test WorkOS environment.");
const url = "http://127.0.0.1:" + port;
const workos = new WorkOS({ apiKey: env.WORKOS_API_KEY, clientId: env.WORKOS_CLIENT_ID });
const users = [];
const run = crypto.randomUUID().slice(0, 9);
let browser;
const errors = [];
async function account(firstName) {
  const email = "inkwrite-test-" + run + "-" + firstName.toLowerCase() + "@inkwrite.example.test";

  const user = await workos.userManagement.createUser({ firstName, email, emailVerified: true });
  users.push(user);
  const { code } = await workos.userManagement.createMagicAuth({ email });
  const session = await workos.userManagement.authenticateWithMagicAuth({
    email,
    code,
    clientId: env.WORKOS_CLIENT_ID,
    session: { sealSession: true, cookiePassword: env.WORKOS_COOKIE_PASSWORD },
  });
  if (!session.sealedSession) throw Error("No session");
  const ctx = await browser.newContext();
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: url });
  await ctx.addCookies([{ name: "wos-session", value: session.sealedSession, url, httpOnly: true }]);
  const p = await ctx.newPage();
  // Hold both directions briefly to force each ordering of a restore race.
  // No wall-clock sleeps or changes to the app's sync client are needed.
  let paused = false;
  let offline = false;
  let currentSocket;
  let batches = 0;
  const queue = [];
  await p.routeWebSocket(/\/sync$/, (socket) => {
    if (offline) return socket.close();
    currentSocket = socket;
    const server = socket.connectToServer();
    const forward = (to) => (data) => {
      if (to === server && typeof data === "string" && data.includes("writing:submitSteps")) batches++;
      if (paused) queue.push(() => to.send(data));
      else to.send(data);
    };
    server.onMessage(forward(socket));
    socket.onMessage(forward(server));
  });
  p.on("pageerror", (e) => errors.push(e.message.slice(0, 180)));
  p.setDefaultTimeout(30000);
  await p.goto(url + "/docs", { timeout: 90000 });
  return {
    p,
    email,
    get batches() {
      return batches;
    },
    disconnect() {
      offline = true;
      return currentSocket.close();
    },
    reconnect() {
      offline = false;
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
      expect(queue.length).toBeGreaterThan(0);
      for (const send of queue.splice(0)) send();
    },
  };
}
const snap = async (p, label) => {
  if (!env.BB_THREAD_STORAGE) return;
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations === 1)
        .map((a) => a.finished),
    );
  });
  await p.screenshot({ path: env.BB_THREAD_STORAGE + "/polish-" + label + ".png" });
};
async function choose(p, label, option) {
  await p.getByRole("button", { name: label, exact: true }).click();
  await p.getByRole("menuitem", { name: option }).click();
}
const content = (p) => p.locator(".ProseMirror").first();

// Simulate a preview where the HTML arrives but React cannot start.
async function checkOpeningRetry(source) {
  const page = await source.context().newPage();
  const documentUrl = source.url();
  try {
    const scripts = /\/_next\/static\/.*\.js(\?.*)?$/;
    await page.route(scripts, (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
    await page.goto(documentUrl);
    const status = page.getByRole("status");
    await expect(status).toHaveText("Opening your document");
    await expect(status).toBeVisible();
    const moving = () => status.evaluate((el) => el.getAnimations({ subtree: true }).length);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(moving).toBeGreaterThan(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(moving).toBe(0);
    await page.setViewportSize({ width: 390, height: 700 });
    await page.evaluate(() => document.fonts.ready);
    const before = await status.boundingBox();
    const retry = page.getByRole("link", { name: "Try again" });
    await expect(retry).toBeHidden();
    await expect(retry).toBeVisible({ timeout: 15000 });
    expect(await status.boundingBox()).toEqual(before);
    expect((await retry.boundingBox()).y).toBeGreaterThan(before.y + before.height);
    await page.unroute(scripts);
    await retry.click();
    await expect(content(page)).toBeVisible({ timeout: 30000 });
    await expect(status.filter({ hasText: "Opening your document" })).toBeHidden();
    await expect(page).toHaveURL(documentUrl);
    console.log("Stalled workspace retry reopened the original document");
  } finally {
    await page.close();
  }
}

async function check() {
  browser = await chromium.launch({ channel: "chrome" });
  const alice = await account("Alice");
  const bob = await account("Bob");
  const a = alice.p,
    b = bob.p;
  await a.getByText("Start a new document", { exact: true }).waitFor({ timeout: 90000 });
  await b.getByText("Start a new document", { exact: true }).waitFor({ timeout: 90000 });
  await snap(a, "empty");
  await a.getByRole("button", { name: "Account" }).click();
  await expect.poll(() => a.locator(".menu-list").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await snap(a, "account");
  await a.getByRole("menuitem", { name: "Profile" }).click();
  await a.getByRole("button", { name: "peach avatar" }).click();
  await snap(a, "profile");
  await a.getByText("Save changes").click();
  await a.getByRole("button", { name: "Account" }).click();
  await a.getByRole("menuitem", { name: "New workspace" }).click();
  await a.getByPlaceholder("Workspace name").fill("Editorial");
  await a.getByRole("button", { name: "Create", exact: true }).click();
  await a.getByPlaceholder("Email address").fill(bob.email);
  await a.getByRole("button", { name: "Invite", exact: true }).click();
  await b.getByText("Join", { exact: true }).click();
  await a.getByRole("button", { name: "Close", exact: true }).click();
  await expect(b.locator(".workspace-name")).toHaveText("Editorial");
  console.log("joined");
  await a.getByText("Start a new document", { exact: true }).click({ timeout: 90000 });
  await content(a).waitFor({ timeout: 75000 });
  console.log("created");
  await expect(a.getByText("Research note")).toBeVisible();
  await snap(a, "blank");
  await a.setViewportSize({ width: 390, height: 844 });
  await snap(a, "blank-mobile");
  await a.setViewportSize({ width: 1280, height: 860 });
  const position = async () => (await a.getByRole("button", { name: "Document menu" }).boundingBox()).x;
  const prior = await position();
  await a.locator(".doc-name").click();
  expect(await position()).toBe(prior);
  await snap(a, "renaming");
  await a.setViewportSize({ width: 390, height: 844 });
  await a.locator("input.doc-name").fill("Revisiting the first set of field notes in winter");
  expect((await a.locator("input.doc-name").boundingBox()).width).toBeGreaterThan(280);
  await snap(a, "renaming-mobile");
  await a.setViewportSize({ width: 1280, height: 860 });
  await a.locator("input.doc-name").fill("Field notes");
  await a.keyboard.press("Enter");
  await content(a).click();
  await a.keyboard.type("Shared page.");
  await expect(a.locator(".cloud-state")).toHaveText("Saved", { timeout: 15000 });
  await b.goto(a.url());
  await expect(b.getByText("You don’t have access")).toBeVisible({ timeout: 20000 });
  console.log("private");
  await a.getByRole("button", { name: "Share", exact: true }).click();
  await expect(a.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await expect(a.getByLabel("Email address")).toBeFocused();
  await snap(a, "share");
  await a.getByLabel("Email address").fill("invalid");
  await expect(a.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  await a.getByLabel("Email address").fill(bob.email);
  await snap(a, "typing");
  await a.getByRole("button", { name: "Add", exact: true }).click();
  await expect(a.getByRole("link", { name: /Email link to/ })).toHaveAttribute("href", /^mailto:/);
  await expect(content(b)).toHaveText("Shared page.", { timeout: 30000 });
  await expect(content(b)).toHaveAttribute("contenteditable", "false");
  await snap(a, "added");
  await a.getByRole("button", { name: "Copy link" }).click();
  await expect(a.getByRole("button", { name: "Copied" })).toBeVisible();
  await snap(a, "copied");
  console.log("viewer");
  await a.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await content(a).click();
  await a.keyboard.press("End");
  await a.keyboard.insertText(" Watching");
  await expect(content(b)).toContainText("Watching", { timeout: 12000 });
  await a.keyboard.press("Control+z");
  await expect(content(b)).not.toContainText("Watching", { timeout: 12000 });
  await a.getByRole("button", { name: "Share", exact: true }).click();
  console.log("live viewer");
  await a.setViewportSize({ width: 360, height: 800 });
  await expect
    .poll(() => a.locator("dialog.cloud-share").evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBe(0);
  await a.setViewportSize({ width: 1280, height: 860 });
  await b.setViewportSize({ width: 390, height: 844 });
  await expect(b.getByLabel("All documents")).toBeInViewport();
  await b.setViewportSize({ width: 1280, height: 860 });
  await a.setViewportSize({ width: 390, height: 844 });
  await snap(a, "share-mobile");
  await a.setViewportSize({ width: 1280, height: 860 });
  await a.getByRole("button", { name: "Access for " + bob.email, exact: true }).click();
  await snap(a, "roles");
  await a.getByRole("menuitem", { name: /Commenter/ }).click();
  await expect(b.locator(".cloud-state")).toHaveText("Comment only", { timeout: 15000 });
  await b.getByRole("button", { name: "Document menu" }).click();
  await expect(b.getByRole("menuitem", { name: "Version history" })).toHaveCount(0);
  await b.keyboard.press("Escape");
  await snap(b, "commenter");
  await b.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(b.getByPlaceholder("Add a comment")).toBeFocused();
  await snap(b, "comments-open");
  await b.getByPlaceholder("Add a comment").fill("Comment only");
  await b.getByRole("button", { name: "Post", exact: true }).click();
  await expect(b.locator("article").getByText("Comment only")).toBeVisible();
  await snap(b, "comment");
  await b.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(b.getByPlaceholder("Write a reply")).toBeFocused();
  await b.getByPlaceholder("Write a reply").fill("One more thought.");
  await b.getByRole("button", { name: "Post", exact: true }).click();
  await b.locator("article").getByText("One more thought.").waitFor();
  await b.setViewportSize({ width: 390, height: 844 });
  await snap(b, "comment-mobile");
  await b.setViewportSize({ width: 1280, height: 860 });
  await b.keyboard.press("Escape");
  await choose(a, "Access for " + bob.email, /Editor/);
  await expect(content(b)).toHaveAttribute("contenteditable", "true", { timeout: 15000 });
  await a.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await content(a).click();
  await a.keyboard.press("End");
  await content(b).click();
  await b.keyboard.press("Home");
  await Promise.all([a.keyboard.insertText(" Alice."), b.keyboard.insertText("Bob. ")]);
  const prose = (p) =>
    content(p).evaluate((el) => {
      const cl = el.cloneNode(true);
      cl.querySelectorAll(".cloud-caret").forEach((e) => e.remove());
      return cl.textContent;
    });
  for (const p of [a, b])
    await expect.poll(() => prose(p), { timeout: 20000 }).toBe("Bob. Shared page. Alice.");
  console.log("converged");
  await a.locator(".cloud-people span").first().waitFor();
  await b.reload();
  await expect.poll(() => prose(b), { timeout: 15000 }).toBe("Bob. Shared page. Alice.");
  console.log("persisted");
  const menu = async (p, label) => {
    await p.getByRole("button", { name: "Document menu" }).click();
    await p.getByRole("menuitem", { name: label }).click();
  };
  // A real deletion across authors, followed by a restore from the other tab.
  await content(a).click();
  await a.keyboard.press("Control+End");
  await a.keyboard.insertText(" Original ending.");
  await expect.poll(() => prose(b), { timeout: 15000 }).toContain("Original ending.");
  await content(b).click();
  await b.keyboard.press("Control+End");
  await b.keyboard.down("Shift");
  for (const _ of "Original ending.") await b.keyboard.press("ArrowLeft");
  await b.keyboard.up("Shift");
  await b.keyboard.insertText("Edited ending.");
  await expect.poll(() => prose(a), { timeout: 15000 }).toContain("Edited ending.");
  await menu(a, "Version history");
  const dialog = a.getByRole("dialog", { name: "Version history" });
  const rows = dialog.locator(".cloud-version");
  await expect(rows.first()).toContainText("Bob");
  await expect(rows.nth(1)).toContainText("Alice");
  await expect(dialog.locator("del").first()).toHaveAttribute("title", "Bob removed");
  await expect(dialog.locator("ins").first()).toHaveAttribute("title", "Bob added");
  await choose(a, "Compare with", "Initial document");
  await expect(dialog.locator(".versions-legend")).toContainText("Alice");
  await expect(dialog.locator(".versions-legend")).toContainText("Bob");
  if (env.BB_THREAD_STORAGE) await a.screenshot({ path: env.BB_THREAD_STORAGE + "/history-desktop.png" });
  await a.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await choose(a, "Compare with", "Previous version");
  await expect(dialog.locator("del").first()).toBeVisible();
  if (env.BB_THREAD_STORAGE) await a.screenshot({ path: env.BB_THREAD_STORAGE + "/history-phone.png" });
  await rows.nth(1).click();
  await dialog.getByRole("button", { name: "View selected version" }).click();
  await expect(dialog.frameLocator("iframe").locator(".doc")).toContainText("Original ending.");
  await dialog.getByText("Restore this version").click();
  await expect(dialog.getByText("Restore for everyone")).toBeVisible();
  await content(b).click();
  await b.keyboard.press("Control+End");
  await b.keyboard.insertText(" New edit.");
  await expect.poll(() => prose(a), { timeout: 15000 }).toContain("New edit.");
  await expect(dialog.getByText("Restore for everyone")).toHaveCount(0);
  await dialog.getByText("Restore this version").click();
  await dialog.getByText("Restore for everyone").click();
  await expect.poll(() => prose(b), { timeout: 15000 }).toContain("Original ending.");
  await a.setViewportSize({ width: 1280, height: 860 });
  await a.keyboard.press("Control+z");
  await expect.poll(() => prose(b), { timeout: 15000 }).toContain("Edited ending. New edit.");
  console.log("Author comparisons, mobile history, stale confirmation, restore and undo passed");
  // After undo the earlier Bob revision matches the live editor, even
  // though the comparison with its predecessor still contains changes.
  await menu(a, "Version history");
  await rows.filter({ hasText: "Bob" }).first().click();
  await expect(dialog.getByText("Matches the current document")).toBeVisible();
  await expect(dialog.getByText("Restore this version")).toHaveCount(0);
  await choose(a, "Compare with", "Initial document");
  await expect(dialog.getByText("Matches the current document")).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(a.locator(".cloud-state")).toHaveText("Saved");
  await a.reload();
  await expect.poll(() => prose(a), { timeout: 15000 }).toContain("Edited ending. New edit.");
  await expect(a.getByText("Review draft")).toHaveCount(0);
  console.log("Identical restore skipped without pending steps or recovery drafts");
  const prepareRestore = async () => {
    await menu(a, "Version history");
    await rows.filter({ hasText: "Initial document" }).click();
    await dialog.getByText("Restore this version").click();
    await expect(dialog.getByText("Restore for everyone")).toBeVisible();
  };
  await prepareRestore();
  alice.pause();
  await content(b).click();
  await b.keyboard.press("Control+End");
  await b.keyboard.insertText(" Won race.");
  await expect(b.locator(".cloud-state")).toHaveText("Saved", { timeout: 15000 });
  await dialog.getByText("Restore for everyone").click();
  await expect.poll(() => prose(a)).toBe("");
  alice.resume();
  await expect(a.getByText(/Restore cancelled/)).toBeVisible({ timeout: 15000 });
  await expect.poll(() => prose(a)).toContain("Won race.");
  await a.getByText(/Restore cancelled/).click();
  await prepareRestore();
  bob.pause();
  await content(b).click();
  await b.keyboard.press("Control+Home");
  await b.keyboard.insertText("Keep this draft. ");
  await expect(b.locator(".cloud-state")).toContainText("Saving");
  await dialog.getByText("Restore for everyone").click();
  await expect.poll(() => prose(a)).toBe("");
  await expect(a.locator(".cloud-state")).toHaveText("Saved", { timeout: 15000 });
  bob.resume();
  await b.getByText("Review draft").click({ timeout: 15000 });
  await expect(b.getByRole("dialog", { name: "Recovery draft" })).toContainText("Keep this draft.");
  await b.getByText("Discard draft").click();
  await expect.poll(() => prose(b)).toBe("");
  await expect(content(a)).toBeFocused();
  await a.keyboard.press("Control+z");
  await expect.poll(() => prose(a)).toContain("Won race.");
  await expect.poll(() => prose(b), { timeout: 15000 }).toContain("Won race.");
  console.log("Concurrent restore cancellation and recovery of conflicting edits passed");
  await menu(a, "Comments");
  await a.getByPlaceholder("Add a comment").fill("Ready?");
  await a.getByRole("button", { name: "Post", exact: true }).click();
  await a.getByText("Ready?").waitFor();
  await menu(b, "Comments");
  await b.getByText("Ready?").waitFor();
  await b.locator("article").filter({ hasText: "Ready?" }).getByText("Resolve", { exact: true }).click();
  await a.getByText("Ready?").waitFor({ state: "hidden" });
  for (const p of [a, b]) await p.keyboard.press("Escape");
  console.log("discussion");
  async function theme(mode) {
    await a.getByRole("button", { name: "Page", exact: true }).click();
    await a.getByRole("button", { name: mode, exact: true }).click();
    await a.getByRole("button", { name: "Page", exact: true }).click();
  }
  await theme("Dark");
  await snap(a, "editor-dark");
  await a.getByRole("button", { name: "Share", exact: true }).click();
  await snap(a, "share-dark");
  await a.keyboard.press("Escape");
  await menu(a, "Comments");
  await snap(a, "comments-dark");
  await a.keyboard.press("Escape");
  await theme("Light");
  await content(a).click();
  await a.keyboard.press("Control+End");
  await a.keyboard.press("Enter");
  await a.keyboard.type("/draw");
  await a.keyboard.press("Enter");
  await expect(a.locator(".drawing-editor canvas").first()).toBeVisible({ timeout: 30000 });
  await expect(b.locator(".drawing-node")).toHaveCount(1, { timeout: 16000 });
  await expect(b.locator(".drawing-editor")).toHaveCount(0);
  await a.keyboard.press("r");
  const area = await a.locator(".drawing-paper").boundingBox();
  await a.mouse.move(area.x + 50, area.y + 48);
  await a.mouse.down();
  await a.mouse.move(area.x + 250, area.y + 168, { steps: 8 });
  await a.mouse.up();
  await a.keyboard.press("Control+Enter");
  await expect(b.locator(".drawing-node img")).toBeVisible({ timeout: 15000 });
  await expect(b.locator(".drawing-editor")).toHaveCount(0);
  await content(a).locator("p").first().click();
  await a.keyboard.press("End");
  await a.keyboard.press("Enter");
  await a.keyboard.press("Control+b");
  await a.keyboard.type("Bold text");
  await a.keyboard.press("Control+b");
  await expect(content(b).locator("strong")).toContainText("Bold text", { timeout: 10000 });
  await b.reload();
  await expect(b.locator(".drawing-node img")).toBeVisible({ timeout: 15000 });
  await expect(content(b).locator("strong")).toContainText("Bold text");
  console.log("drawing, focus and formatting persisted");
  await content(a).click();
  await a.keyboard.press("Control+End");
  await a.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 100;
    c.height = 80;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "red";
    ctx.fillRect(1, 1, 35, 35);
    const blob = await new Promise((r) => c.toBlob(r));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "ink.png", { type: "image/png" }));
    document
      .querySelector(".ProseMirror")
      .dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  });
  const pic = b.locator('img[src^="/media/"]').first();
  await pic.waitFor({ timeout: 15000 });
  await expect.poll(() => pic.evaluate((el) => el.naturalWidth), { timeout: 12000 }).toBe(100);
  const media = await pic.getAttribute("src");
  console.log("media loaded");
  await a.setViewportSize({ width: 390, height: 844 });
  await expect(a.getByRole("button", { name: "Share", exact: true })).toBeInViewport();
  await a.setViewportSize({ width: 1280, height: 860 });
  await a.getByRole("button", { name: "Share", exact: true }).click();
  const removeAction = a.getByRole("button", { name: "Remove access for " + bob.email });
  const rect = await removeAction.boundingBox();
  await removeAction.click();
  await a.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect(removeAction).toBeVisible();
  await removeAction.click();
  await snap(a, "remove");
  await a.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(b.getByText("You don’t have access")).toBeVisible({ timeout: 15000 });
  console.log("revoked");
  await expect
    .poll(() => b.evaluate(async (src) => (await fetch(src)).status, media), { timeout: 12000 })
    .toBe(404);
  console.log("media revocation");
  await choose(a, "General access", /Viewer/);
  await expect(content(b)).toHaveAttribute("contenteditable", "false", { timeout: 15000 });
  await b.getByLabel("All documents").click();
  await b.getByRole("button", { name: "Shared" }).click();
  await b.getByRole("link", { name: "Field notes" }).waitFor();
  await choose(a, "General access", "Restricted");
  await expect(b.getByRole("link", { name: "Field notes" })).toHaveCount(0, { timeout: 15000 });
  await b.goto(a.url());
  await expect(b.getByText("You don’t have access")).toBeVisible({ timeout: 15000 });
  await choose(a, "Workspace access", /Viewer/);
  await expect(content(b)).toHaveAttribute("contenteditable", "false", { timeout: 15000 });
  await b.getByLabel("All documents").click();
  await b.getByRole("link", { name: "Field notes" }).waitFor();
  await a.keyboard.press("Escape");
  await a.getByLabel("All documents").click();
  await a.getByRole("button", { name: "Shared", exact: true }).click();
  await expect(a.getByRole("link", { name: "Field notes" })).toBeVisible();
  await snap(a, "shared-owner");
  for (const template of ["Journal", "Engineering"]) {
    await b.getByRole("button", { name: template, exact: true }).click();
    await content(b).waitFor();
    await b.getByLabel("All documents").click();
    await b.getByRole("link", { name: "Field notes" }).waitFor();
  }
  await snap(b, "library");
  await b.getByRole("button", { name: "List view" }).click();
  await snap(b, "list");
  await b.getByRole("button", { name: "Grid view" }).click();
  await b.setViewportSize({ width: 390, height: 844 });
  await snap(b, "library-mobile");
  for (const filter of ["Shared", "Starred", "Archived", "All"]) {
    const button = b.getByRole("button", { name: filter, exact: true });
    await button.click();
    await expect(button).toBeInViewport();
    await expect(button.locator("span")).toBeVisible();
    await snap(b, "filter-" + filter.split(" ")[0]);
  }
  await b.getByRole("button", { name: "Research", exact: true }).click();
  await expect(content(b)).toContainText("A room with an echo", { timeout: 15000 });
  console.log("Workspace sharing and link revocation passed");
  await checkOpeningRetry(b);
  await offlineCheck(bob);
  expect(errors).toEqual([]);
}

async function offlineCheck(bob) {
  const b = bob.p;
  await expect(b.locator(".cloud-state")).toHaveText("Saved", { timeout: 15000 });
  await content(b).locator(":scope > p").first().click();
  await b.keyboard.press("Control+End");
  await b.keyboard.press("Enter");
  const before = bob.batches;
  const typed = "Typing twenty letters.";
  await b.keyboard.type(typed, { delay: 28 });
  await expect(b.locator(".cloud-state")).toHaveText("Saved", { timeout: 15000 });
  console.log(typed.length + " keystrokes + Enter, " + (bob.batches - before) + " document submissions");
  expect(bob.batches - before).toBeGreaterThan(0);
  expect(bob.batches - before).toBeLessThan(typed.length / 2);
  await bob.disconnect();
  await expect(b.locator(".cloud-state")).toContainText("Offline", { timeout: 15000 });
  await b.keyboard.insertText(" Offline words.");
  const stored = () =>
    b.evaluate(() =>
      Object.keys(localStorage).some(
        (k) => k.startsWith("inkwrite.pending/") && localStorage.getItem(k)?.includes("Offline words."),
      ),
    );
  await expect.poll(stored).toBe(true);
  const status = b.locator(".cloud-state");
  await expect(status).toBeInViewport();
  await expect(status).toHaveCSS("color", "rgb(23, 23, 25)");
  await snap(b, "offline");
  bob.reconnect();
  await expect(b.locator(".cloud-state")).toHaveText("Saved", { timeout: 30000 });
  await expect.poll(stored).toBe(false);
  await b.reload();
  await expect(content(b)).toContainText(typed + " Offline words.", { timeout: 20000 });
  await expect(b.getByText("Review draft")).toHaveCount(0);
  console.log("Offline writing, local persistence, automatic sync and reload passed");
  await bob.disconnect();
  await expect(b.locator(".cloud-state")).toContainText("Offline", { timeout: 15000 });
  await content(b).locator(":scope > p").first().click();
  await b.keyboard.insertText("Recover this sentence");
  await expect
    .poll(() =>
      b.evaluate(() =>
        Object.keys(localStorage).some(
          (k) =>
            k.startsWith("inkwrite.pending/") && localStorage.getItem(k)?.includes("Recover this sentence"),
        ),
      ),
    )
    .toBe(true);
  const docUrl = b.url();
  const page = await b.context().newPage();
  await b.close();
  await page.goto(docUrl);
  await page.getByText("Review draft").click();
  await expect(page.getByRole("dialog", { name: "Recovery draft" })).toContainText("Recover this sentence");
  console.log("Pending changes recovered after closing the offline tab");
}

try {
  await check();
} catch (error) {
  for (const [index, ctx] of (browser?.contexts() ?? []).entries())
    await snap(ctx.pages()[0], "error" + index).catch(() => {});
  console.log(errors);
  throw error;
} finally {
  await browser?.close();
  await Promise.all(users.map((user) => workos.userManagement.deleteUser(user.id)));
}
