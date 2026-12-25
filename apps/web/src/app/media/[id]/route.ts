import { withAuth } from "@workos-inc/authkit-nextjs";
import { fetchAction } from "convex/nextjs";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { accessToken } = await withAuth();
  if (!accessToken) return new Response(null, { status: 401 });
  const { id } = await params;
  const photo = await fetchAction(
    api.media.download,
    { id: id as Id<"media"> },
    { token: accessToken },
  ).catch(() => null);
  if (!photo) return new Response(null, { status: 404 });
  return new Response(photo.bytes, {
    headers: {
      "Content-Type": photo.type,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
