import "server-only";
import type { SocialProvider } from "./signInMethods";
import { sealData, unsealData } from "iron-session";

export const redirectUri = process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!;
export const destination = (path: unknown): string =>
  typeof path === "string" && /^\/docs(?:\/[a-z0-9]+)?$/.test(path) ? path : "/docs";

export const options = {
  httpOnly: true,
  secure: redirectUri?.startsWith("https:"),
  path: "/",
  sameSite: "lax" as const,
  maxAge: 600,
};
const settings = { password: process.env.WORKOS_COOKIE_PASSWORD!, ttl: 600 };
export const seal = (value: object) => sealData(value, settings);
export const read = <T>(value: string) => unsealData<T>(value, settings);
// A browser preference only. No account identifiers or session data.
export const methodCookie = "ink-last-method";
export const methodOptions = { ...options, maxAge: 180 * 24 * 60 * 60 };
export type Flow = { provider: SocialProvider; state: string; codeVerifier: string; next: string };
