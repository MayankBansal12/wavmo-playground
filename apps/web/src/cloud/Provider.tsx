"use client";
import { useAccessToken, useAuth } from "@workos-inc/authkit-nextjs/components";
import { ConvexProviderWithAuth, ConvexReactClient, useAction, useConvexAuth } from "convex/react";
import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { api } from "../../convex/_generated/api";
import { Opening, Pending } from "./Opening";

const Library = dynamic(() => import("./Library"), {
  ssr: false,
  loading: Pending,
});
const Document = dynamic(() => import("./Document"), {
  ssr: false,
  loading: Pending,
});

function useWorkOS() {
  const { user, loading } = useAuth();
  const { getAccessToken, refresh } = useAccessToken();
  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) =>
      (await (forceRefreshToken ? refresh() : getAccessToken())) ?? null,
    [getAccessToken, refresh],
  );
  return { isLoading: loading, isAuthenticated: !!user, fetchAccessToken };
}

function Account({ id }: { id?: string }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { user } = useAuth();
  const connect = useAction(api.users.connect);
  const [profile, setProfile] = useState("");
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    let live = true;
    void connect({}).then(
      () => {
        if (live) setProfile(user.id);
      },
      () => {
        if (live) setProfile("failed");
      },
    );
    return () => {
      live = false;
    };
  }, [isAuthenticated, user?.id, connect]);
  if (!isLoading && (!isAuthenticated || profile === "failed"))
    return (
      <main className="cloud-center" role="alert">
        Couldn’t verify your account.
        <button className="cloud-primary" onClick={() => location.reload()}>
          Try again
        </button>
      </main>
    );
  if (!isAuthenticated || !user || profile !== user.id) return <Pending />;
  return id ? <Document key={id} documentKey={id} /> : <Library />;
}

export function CloudProvider({ id }: { id?: string }) {
  const [client] = useState(() => new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!));
  return (
    <ConvexProviderWithAuth client={client} useAuth={useWorkOS}>
      <Account id={id} />
      <Opening documentId={id} />
    </ConvexProviderWithAuth>
  );
}
