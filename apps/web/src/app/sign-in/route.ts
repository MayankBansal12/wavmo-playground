import { getWorkOS } from "@workos-inc/authkit-nextjs";
import { isSocialProvider } from "@/cloud/signInMethods";
import { NextResponse } from "next/server";
import { destination, redirectUri, options, seal } from "@/cloud/auth";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const next = destination(params.get("next"));
  const provider = params.get("provider");
  if (!isSocialProvider(provider)) return NextResponse.redirect(new URL(next, redirectUri));
  const { url, state, codeVerifier } = await getWorkOS().userManagement.getAuthorizationUrlWithPKCE({
    provider,
    redirectUri,
  });
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set("ink-login", await seal({ state, codeVerifier, next, provider }), options);
  return response;
}
