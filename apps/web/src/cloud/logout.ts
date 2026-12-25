"use server";
import { getWorkOS, withAuth } from "@workos-inc/authkit-nextjs";
import { cookies } from "next/headers";

// Revoke this session directly so switching accounts can keep the exact
// document URL without registering every document as a logout redirect.
export async function endSession() {
  const { sessionId } = await withAuth();
  if (sessionId) await getWorkOS().userManagement.revokeSession({ sessionId });
  const jar = await cookies();
  const name = process.env.WORKOS_COOKIE_NAME || "wos-session";
  const domain = process.env.WORKOS_COOKIE_DOMAIN;
  if (domain) jar.delete({ name, domain, path: "/" });
  else jar.delete(name);
  for (const key of ["workos-access-token", "ink-login", "ink-challenge"]) jar.delete(key);
}
