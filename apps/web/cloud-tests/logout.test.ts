import { test, expect, vi, afterEach } from "vitest";

const { remove, revoke } = vi.hoisted(() => ({ remove: vi.fn(), revoke: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ delete: remove }) }));
vi.mock("@workos-inc/authkit-nextjs", () => ({
  getWorkOS: () => ({ userManagement: { revokeSession: revoke } }),
  withAuth: async () => ({ sessionId: "current" }),
}));
import { endSession } from "../src/cloud/logout";

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

test("switching accounts revokes this session and clears login challenges", async () => {
  vi.stubEnv("WORKOS_COOKIE_NAME", undefined);
  vi.stubEnv("WORKOS_COOKIE_DOMAIN", undefined);
  await endSession();
  expect(revoke).toHaveBeenCalledWith({ sessionId: "current" });
  for (const key of ["wos-session", "workos-access-token", "ink-login", "ink-challenge"])
    expect(remove).toHaveBeenCalledWith(key);
});

test("custom WorkOS cookies are cleared at the same domain and path", async () => {
  vi.stubEnv("WORKOS_COOKIE_NAME", "writing");
  vi.stubEnv("WORKOS_COOKIE_DOMAIN", ".example.test");
  await endSession();
  expect(remove).toHaveBeenCalledWith({ name: "writing", domain: ".example.test", path: "/" });
  expect(remove).toHaveBeenCalledWith("ink-challenge");
});
