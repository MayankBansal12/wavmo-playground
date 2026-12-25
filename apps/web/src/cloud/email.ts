"use server";
import { getWorkOS, saveSession } from "@workos-inc/authkit-nextjs";
import { cookies } from "next/headers";
import { destination, options, read, redirectUri, seal, methodCookie, methodOptions } from "./auth";

type Challenge = { email: string; next: string; sent: number; attempt?: string; link?: boolean };
const key = "ink-challenge";
type Link = { purpose: "sign-in"; code: string; email: string; sent: number };

async function sendLink(challenge: Challenge, code: string) {
  const { RESEND_API_KEY, INKWRITE_EMAIL_FROM } = process.env;
  if (!RESEND_API_KEY || !INKWRITE_EMAIL_FROM) return false;
  const token = await seal({ purpose: "sign-in", email: challenge.email, sent: challenge.sent, code });
  // The fragment never reaches a server access log. Opening it does not
  // redeem the code. Confirmation is bound to the initiating browser.
  const url = new URL(challenge.next, redirectUri);
  url.hash = "continue=" + encodeURIComponent(token);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: INKWRITE_EMAIL_FROM,
      to: [challenge.email],
      subject: "Sign in to Inkwrite",
      text:
        "Continue in the browser where you requested this link:\n" +
        url.href +
        "\n\nOr enter " +
        code +
        " in Inkwrite. This code expires in 10 minutes. If you didn’t request it, ignore this email.",
    }),
  });
  if (!response.ok) throw new Error("Email delivery failed");
  return true;
}

export async function pendingEmail(path: string) {
  const jar = await cookies();
  const challenge = await read<Challenge>(jar.get(key)?.value || "").catch(() => null);
  if (!challenge?.email || challenge.next !== destination(path) || Date.now() - challenge.sent >= 600000)
    return null;
  return { email: challenge.email, link: !!challenge.link, sentAt: challenge.sent };
}

export async function requestEmail(address: string, path: string) {
  const email = address.trim().toLowerCase();
  const next = destination(path);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { error: "Enter a valid email address." };
  const jar = await cookies();
  const prior = await read<Challenge>(jar.get(key)?.value || "").catch(() => null);
  if (prior?.email === email && Date.now() - prior.sent < 30000) {
    // The writer explicitly entered the same address on a second shared link.
    // Resume there on reload without restarting the original code's lifetime.
    if (prior.next !== next) {
      const maxAge = Math.ceil((prior.sent + 600000 - Date.now()) / 1000);
      jar.set(key, await seal({ ...prior, next }), { ...options, maxAge });
    }
    return { sent: true, link: !!prior.link, reused: true, sentAt: prior.sent };
  }
  try {
    const magic = await getWorkOS().userManagement.createMagicAuth({ email });
    const challenge = { email, next, sent: Date.now(), attempt: magic.radarAuthAttemptId };
    const link = await sendLink(challenge, magic.code);
    jar.set(key, await seal({ ...challenge, link }), options);
    return { sent: true, link, sentAt: challenge.sent };
  } catch {
    return { error: "We couldn’t send a code. Check your address or try again in a minute." };
  }
}

export async function verifyEmail(code: string, link?: string, path?: string) {
  const jar = await cookies();
  const challenge = await read<Challenge>(jar.get(key)?.value || "").catch(() => null);
  if (!challenge?.email || Date.now() - challenge.sent >= 600000)
    return { error: "Request a fresh code to continue." };
  if (link) {
    const saved = await read<Link>(link).catch(() => null);
    if (saved?.purpose !== "sign-in" || saved.email !== challenge.email || saved.sent !== challenge.sent)
      return { error: "Open the latest link in the browser that requested it, or enter the code." };
    code = saved.code;
  }
  if (!/^\d{6}$/.test(code)) return { error: "Enter the six digits in your email." };
  try {
    const auth = await getWorkOS().userManagement.authenticateWithMagicAuth({
      email: challenge.email,
      code,
      radarAuthAttemptId: challenge.attempt,
    });
    await saveSession(auth, redirectUri);
    jar.set(methodCookie, "email", methodOptions);
    jar.delete(key);
    return { next: destination(path ?? challenge.next) };
  } catch (e) {
    if (e instanceof Error && e.message.includes("authentication_method_not_allowed"))
      return {
        error: "Email sign-in is unavailable. Choose Google, GitHub or Apple instead.",
        unavailable: true,
      };
    return { error: "That code didn’t work. Check the code or request a new one." };
  }
}
