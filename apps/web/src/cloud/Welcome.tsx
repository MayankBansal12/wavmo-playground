"use client";
import { useState, useRef, useEffect } from "react";
import { ArrowRight, ArrowLeft, ChevronDown, Mail } from "lucide-react";
import { requestEmail, verifyEmail } from "./email";
import { Wordmark } from "@/app/lp-v0/Wordmark";
import { Ink } from "@/components/Ink";
import painting from "@/app/lp-v0/evening-1440.webp";
import type { signInChoices, SocialProvider } from "./signInMethods";
import "./welcome.css";

const providers = {
  GoogleOAuth: { label: "Google", icon: <img src="/google-g.png" alt="" width="20" height="20" /> },
  AppleOAuth: {
    label: "Apple",
    icon: (
      <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
        <path d="M17.1.5c.2 2.9-2.35 5.53-5 5.45-.3-2.81 2.37-5.29 5-5.45M20.96 8.4c-3.35 2.06-3.1 6.9.62 8.44-.72 2.02-2.95 6.35-5.4 6.42-1.3.03-2.2-.8-3.95-.8s-2.74.84-4 .84C5.2 23.27 2.1 16.88 2.1 12.83c0-4.3 2.7-6.7 5.74-6.7 1.6 0 3.24 1.06 4.15 1.06S14.77 6 16.65 6c.84 0 3.05.25 4.31 2.4" />
      </svg>
    ),
  },
  GitHubOAuth: {
    label: "GitHub",
    icon: (
      <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
        <path d="M12 .4a12 12 0 0 0-3.8 23.4c.6.1.82-.25.82-.58v-2.3c-3.35.73-4.06-1.41-4.06-1.41-.55-1.4-1.34-1.77-1.34-1.77-1.1-.75.08-.74.08-.74 1.22.09 1.86 1.26 1.86 1.26 1.08 1.87 2.84 1.33 3.53 1.02.1-.8.42-1.33.77-1.64-2.68-.31-5.5-1.34-5.5-5.96 0-1.32.48-2.4 1.25-3.24-.12-.31-.54-1.54.12-3.2 0 0 1.02-.32 3.32 1.25a11.4 11.4 0 0 1 6 0c2.31-1.57 3.32-1.25 3.32-1.25.66 1.66.24 2.89.12 3.2.78.84 1.25 1.92 1.25 3.24 0 4.63-2.83 5.64-5.52 5.95.44.37.82 1.11.82 2.24v3.34c0 .33.22.7.83.58A12 12 0 0 0 12 .4" />
      </svg>
    ),
  },
};

const lastUsed = (
  <span className="welcome-last" aria-hidden="true">
    Last used
  </span>
);

function SocialLink({ provider, path, last }: { provider: SocialProvider; path: string; last?: boolean }) {
  const { label, icon } = providers[provider];
  return (
    <a
      href={"/sign-in?provider=" + provider + "&next=" + path}
      aria-description={last ? "Last used" : undefined}
    >
      {icon}
      Continue with {label}
      {last && lastUsed}
    </a>
  );
}

export default function Welcome({
  id,
  retry,
  pending,
  choices,
}: {
  id?: string;
  retry: boolean;
  choices: ReturnType<typeof signInChoices>;
  pending: { email: string; link: boolean; sentAt: number } | null;
}) {
  const path = id ? "/docs/" + id : "/docs";
  const [email, setEmail] = useState(pending?.email ?? "");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(!!pending);
  const [link, setLink] = useState("");
  const [includesLink, setIncludesLink] = useState(!!pending?.link);
  const [sentAt, setSentAt] = useState(pending?.sentAt ?? 0);
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (!sentAt) return;
    const update = () => setWait(Math.max(0, Math.min(30, Math.ceil((sentAt + 30000 - Date.now()) / 1000))));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [sentAt]);
  useEffect(() => {
    function readLink() {
      const token = new URLSearchParams(location.hash.slice(1)).get("continue");
      if (!token) return;
      history.replaceState(history.state, "", location.pathname);
      setLink(token);
    }
    // Returning to the same document in this tab only changes the fragment.
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(retry ? "Sign-in wasn’t completed. Please try again." : "");
  const [note, notice] = useState("");
  const field = useRef<HTMLInputElement>(null);
  async function submit(resend = false) {
    if (busy) return;
    setBusy(true);
    fail("");
    notice("");
    try {
      if ((!sent && !link) || resend) {
        const result = await requestEmail(email, path);
        if (result.error) fail(result.error);
        else {
          setCode("");
          setSent(true);
          setIncludesLink(!!result.link);
          setSentAt(result.sentAt ?? 0);
          if (result.reused) notice("You can still use the last code we sent.");
          else if (resend) notice("New code sent.");
          requestAnimationFrame(() => field.current?.focus());
        }
      } else {
        const result = await verifyEmail(code, link, path);
        if (result.next) {
          location.assign(result.next);
          return;
        }
        setLink("");
        if (result.unavailable) setSent(false);
        fail(result.error || "Please try again.");
      }
    } catch {
      fail("Check your connection and try again.");
    }
    setBusy(false);
  }
  const emailFirst = choices.last === "email";
  const choosing = !link && !sent;
  const social = (
    <div className="welcome-social">
      <SocialLink provider={choices.first} path={path} last={choices.first === choices.last} />
      <SocialLink provider={choices.second} path={path} last={choices.last === choices.second} />
    </div>
  );
  const divider = <div className="welcome-or">or</div>;
  return (
    <main className="welcome">
      <section className="welcome-sheet">
        <a href="/" className="welcome-brand" aria-label="Inkwrite home">
          <Ink size={24} />
          <Wordmark solid />
        </a>
        <div className="welcome-body">
          {sent && !link && (
            <button
              className="welcome-back"
              onClick={() => {
                setSent(false);
                fail("");
                notice("");
              }}
            >
              <ArrowLeft size={16} />
              Change email
            </button>
          )}
          <h1>
            {link
              ? "Continue to Inkwrite"
              : sent
                ? "Check your inbox"
                : id
                  ? "Sign in to open this document"
                  : "Sign in or create an account"}
          </h1>
          {(link || sent || id) && (
            <p>
              {link ? (
                "Confirm sign-in in this browser."
              ) : sent ? (
                <>
                  {includesLink
                    ? "Open the link or enter the code sent to"
                    : "Enter the six-digit code we sent to"}{" "}
                  <strong>{email}</strong>.
                </>
              ) : (
                "If you were invited by email, use that address."
              )}
            </p>
          )}
          {choosing && !emailFirst && (
            <>
              {social}
              {divider}
            </>
          )}
          <form
            className={choosing && !emailFirst ? "welcome-alternative" : undefined}
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {link ? null : sent ? (
              <input
                ref={field}
                className="welcome-code"
                type="text"
                inputMode="numeric"
                aria-label="Six-digit code"
                value={code}
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                required
                placeholder="000000"
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            ) : (
              <label>
                <Mail size={17} />
                <input
                  required
                  type="email"
                  name="email"
                  autoComplete="email"
                  aria-label="Email address"
                  value={email}
                  placeholder="Email address"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            <button disabled={busy} aria-description={choosing && emailFirst ? "Last used" : undefined}>
              {busy ? "One moment…" : sent || link ? "Continue" : "Continue with email"}
              {choosing && emailFirst ? lastUsed : <ArrowRight size={17} />}
            </button>
          </form>
          {error && <small role="alert">{error}</small>}
          {note && <small role="status">{note}</small>}
          {link ? (
            <button
              className="welcome-back"
              onClick={() => {
                setLink("");
                setSent(false);
              }}
            >
              Use another email
            </button>
          ) : sent ? (
            <button className="welcome-back" disabled={busy || wait > 0} onClick={() => void submit(true)}>
              {wait ? "Resend in " + wait + "s" : "Resend code"}
            </button>
          ) : (
            <>
              {emailFirst && (
                <>
                  {divider}
                  {social}
                </>
              )}
              <details className="welcome-more">
                <summary>
                  More options {choices.last === choices.more && lastUsed}{" "}
                  <ChevronDown size={15} aria-hidden="true" />
                </summary>
                <SocialLink provider={choices.more} path={path} last={choices.last === choices.more} />
              </details>
            </>
          )}
        </div>
        <a href="/playground" className="welcome-local">
          Try the playground without signing in
        </a>
      </section>
      <img className="welcome-art" src={painting.src} alt="" />
    </main>
  );
}
