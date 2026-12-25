import { withAuth } from "@workos-inc/authkit-nextjs";
import { AuthKitProvider } from "@workos-inc/authkit-nextjs/components";
import { cookies } from "next/headers";
import { methodCookie } from "@/cloud/auth";
import { signInChoices } from "@/cloud/signInMethods";
import { notFound } from "next/navigation";
import { pendingEmail } from "@/cloud/email";
import Welcome from "@/cloud/Welcome";
import { CloudProvider } from "@/cloud/Provider";
import "@/cloud/cloud.css";

export default async function Documents({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<{ signin?: string }>;
}) {
  const { path } = await params;
  if (path && (path.length !== 1 || !/^[a-z0-9]+$/.test(path[0]))) notFound();
  const id = path?.[0];
  if (!process.env.WORKOS_CLIENT_ID || !process.env.NEXT_PUBLIC_CONVEX_URL)
    return (
      <main className="cloud-center">
        Cloud sign-in isn’t configured.<a href="/playground">Write on this device</a>
      </main>
    );
  const { accessToken: _, ...auth } = await withAuth();
  if (!auth.user) {
    const choices = signInChoices(
      (await cookies()).get(methodCookie)?.value,
    );
    const retry = (await searchParams).signin === "retry";
    return (
      <Welcome
        id={id}
        choices={choices}
        retry={retry}
        pending={retry ? null : await pendingEmail(id ? "/docs/" + id : "/docs")}
      />
    );
  }
  return (
    <AuthKitProvider initialAuth={auth}>
      <CloudProvider id={id} />
    </AuthKitProvider>
  );
}
