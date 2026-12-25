import { authkitProxy } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextProxy } from "next/server";

export const proxy: NextProxy = (request, event) => {
  if (!process.env.WORKOS_CLIENT_ID) return NextResponse.next();
  return authkitProxy()(request, event);
};
export const config = { matcher: ["/media/:path*", "/docs/:path*", "/sign-in", "/sign-up", "/callback"] };
