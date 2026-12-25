import { test, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { signInChoices } from "../src/cloud/signInMethods";
import { GET as begin } from "../src/app/sign-in/route";
import { GET as callback } from "../src/app/callback/route";

const { session, exchange } = vi.hoisted(() => {
  process.env.WORKOS_COOKIE_PASSWORD = crypto.randomUUID();
  process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI = "https://inkwrite.example.test/callback";
  return { session: vi.fn(), exchange: vi.fn() };
});
vi.mock("server-only", () => ({}));
vi.mock("@/cloud/auth", () => import("../src/cloud/auth"));
vi.mock("@/cloud/signInMethods", () => import("../src/cloud/signInMethods"));
vi.mock("@workos-inc/authkit-nextjs", () => ({
  getWorkOS: () => ({
    userManagement: {
      getAuthorizationUrlWithPKCE: async () => ({
        state: "test-state",
        codeVerifier: "verifier",
        url: "https://api.workos.com/",
      }),
      authenticateWithCode: exchange,
    },
  }),
  saveSession: session,
}));

beforeEach(() => vi.resetAllMocks());

test("provider preference never hides Apple or promotes GitHub", () => {
  expect(signInChoices("unknown")).toEqual({
    first: "GoogleOAuth",
    second: "AppleOAuth",
    more: "GitHubOAuth",
    last: undefined,
  });
  expect(signInChoices("GitHubOAuth")).toEqual({
    first: "GoogleOAuth",
    second: "AppleOAuth",
    more: "GitHubOAuth",
    last: "GitHubOAuth",
  });
});

async function attempt(query: string) {
  const start = await begin(
    new Request("https://inkwrite.example.test/sign-in?provider=AppleOAuth&next=/docs/share123"),
  );
  expect(start.cookies.has("ink-last-method")).toBe(false);
  const request = new NextRequest("https://inkwrite.example.test/callback?" + query);
  request.cookies.set("ink-login", start.cookies.get("ink-login")!.value);
  request.cookies.set("ink-last-method", "email");
  return callback(request);
}

test("only the provider from the completed login is remembered", async () => {
  const response = await attempt("state=test-state&code=test&provider=GitHubOAuth");
  expect(exchange).toHaveBeenCalledWith({ code: "test", codeVerifier: "verifier" });
  expect(session).toHaveBeenCalledTimes(1);
  expect(response.cookies.get("ink-last-method")).toMatchObject({
    value: "AppleOAuth",
    httpOnly: true,
    secure: true,
    maxAge: 180 * 86400,
  });
  expect(response.headers.get("location")).toBe("https://inkwrite.example.test/docs/share123");
});

test("cancellations and login failures leave the previous preference alone", async () => {
  for (const query of ["error=access_denied&state=test-state", "code=test&state=invalid"]) {
    const response = await attempt(query);
    expect(response.cookies.has("ink-last-method")).toBe(false);
    expect(response.headers.get("location")).toBe("https://inkwrite.example.test/docs/share123?signin=retry");
  }
  expect(exchange).not.toHaveBeenCalled();
  session.mockRejectedValueOnce(new Error("Session failed"));
  const failed = await attempt("state=test-state&code=test");
  expect(failed.cookies.has("ink-last-method")).toBe(false);
});
