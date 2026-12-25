import { test, expect, vi, beforeEach, afterEach } from "vitest";
const { jar, session, auth, send } = vi.hoisted(() => {
  process.env.WORKOS_COOKIE_PASSWORD = crypto.randomUUID();
  process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI = "https://inkwrite.example.test/callback";
  return { jar: new Map<string, string>(), session: vi.fn(), auth: vi.fn(), send: vi.fn() };
});
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (key: string) => ({ value: jar.get(key) }),
    set: (key: string, value: string) => jar.set(key, value),
    delete: (key: string) => jar.delete(key),
  }),
}));
vi.mock("@workos-inc/authkit-nextjs", () => ({
  getWorkOS: () => ({ userManagement: { createMagicAuth: send, authenticateWithMagicAuth: auth } }),
  saveSession: session,
}));
import { requestEmail, verifyEmail, pendingEmail } from "../src/cloud/email";

beforeEach(() => {
  jar.clear();
  vi.clearAllMocks();
  send.mockResolvedValue({ code: "123456", radarAuthAttemptId: "attempt" });
  auth.mockImplementation(async ({ code }) => {
    if (code !== "123456") throw new Error();
    return { user: { id: "test" } };
  });
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("INKWRITE_EMAIL_FROM", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("an email challenge returns to the shared document and is consumed once", async () => {
  const email = "test@example.test";
  expect(await requestEmail(email, "/docs/share123")).toMatchObject({ sent: true, link: false });
  expect(await pendingEmail("/docs/share123")).toMatchObject({ email, link: false });
  expect(await pendingEmail("/docs/other")).toBeNull();
  expect(await requestEmail(email, "/docs/share123")).toMatchObject({ sent: true, reused: true });
  expect(send).toHaveBeenCalledTimes(1);
  expect((await verifyEmail("654321")).error).toBeTruthy();
  expect(session).not.toHaveBeenCalled();
  expect(jar.has("ink-last-method")).toBe(false);
  expect(await verifyEmail("123456")).toEqual({ next: "/docs/share123" });
  expect(session).toHaveBeenCalledTimes(1);
  expect(jar.get("ink-last-method")).toBe("email");
  expect(await pendingEmail("/docs/share123")).toBeNull();
  expect((await verifyEmail("123456")).error).toBeTruthy();
});

test("explicitly reusing a code for a second document survives a reload there", async () => {
  const email = "test@example.test";
  const first = await requestEmail(email, "/docs/first");
  expect(await pendingEmail("/docs/second")).toBeNull();
  const second = await requestEmail(email, "/docs/second");
  expect(second).toMatchObject({ reused: true, sentAt: first.sentAt });
  expect(send).toHaveBeenCalledTimes(1);
  expect(await pendingEmail("/docs/second")).toMatchObject({ email, sentAt: first.sentAt });
  expect(await pendingEmail("/docs/first")).toBeNull();
  expect(await verifyEmail("123456")).toEqual({ next: "/docs/second" });
});

test("links are bound to their requesting browser and external destinations are ignored", async () => {
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.stubEnv("INKWRITE_EMAIL_FROM", "ink@example.test");
  let body = "";
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    body = JSON.parse(String(init.body)).text;
    return { ok: true };
  });
  expect(await requestEmail("test@example.test", "//other.example.test")).toMatchObject({
    sent: true,
    link: true,
  });
  const url = new URL(body.split("\n")[1]);
  expect(url.origin + url.pathname).toBe("https://inkwrite.example.test/docs");
  const token = new URLSearchParams(url.hash.slice(1)).get("continue")!;
  const challenge = jar.get("ink-challenge")!;
  jar.clear();
  expect((await verifyEmail("", token)).error).toBeTruthy();
  jar.set("ink-challenge", challenge);
  expect(await verifyEmail("", token)).toEqual({ next: "/docs" });
  expect(jar.get("ink-last-method")).toBe("email");
});
