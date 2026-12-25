import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { useEffect, useRef, useState } from "react";
import { Check, Globe, Link2, LockKeyhole, Mail, UserMinus, Users, X } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { Face } from "./Avatar";
import { ChoiceMenu } from "./ChoiceMenu";
import "./share.css";

export type OpenDocument = NonNullable<FunctionReturnType<typeof api.documents.open>>;
type Role = NonNullable<OpenDocument["link"]>;
const roles = [
  { key: "viewer", label: "Viewer", hint: "Read the document and comments" },
  { key: "commenter", label: "Commenter", hint: "Read, comment and reply" },
  { key: "editor", label: "Editor", hint: "Edit and restore previous versions" },
] as const;

export function Share({ file, avatar, close }: { avatar?: number; file: OpenDocument; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const share = useMutation(api.documents.share);
  const { user } = useAuth();
  const name = useQuery(api.users.myName);
  const [added, setAdded] = useState("");
  const recent = file.grants.find((g) => g.email === added);
  const [error, fail] = useState("");
  const [address, setAddress] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [removing, remove] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, copy] = useState(false);
  const url = location.origin + "/docs/" + file.id;
  const email = address.trim().toLowerCase();
  const duplicate = file.grants.some((g) => g.email === email) || user?.email?.toLowerCase() === email;
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !duplicate;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    if (matchMedia("(min-width: 761px) and (pointer: fine)").matches) el.querySelector("input")?.focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => copy(false), 1900);
    return () => clearTimeout(timer);
  }, [copied]);
  async function change(value: string, who?: string, team = false) {
    if (busy) return false;
    setBusy(true);
    fail("");
    try {
      await share({
        id: file.id,
        email: who,
        team,
        grant: file.grants.find((g) => g.email === who)?.id,
        role: (value || null) as Role | null,
      });
      remove("");
      return true;
    } catch (e) {
      fail(e instanceof ConvexError ? String(e.data) : "Couldn’t update access. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  function access(team: boolean) {
    const current = (team ? file.team : file.link) || "";
    const label = team ? "Workspace access" : "General access";
    return (
      <section className="access-line">
        <i>{team ? <Users size={17} /> : current ? <Globe size={17} /> : <LockKeyhole size={17} />}</i>
        <span>
          <b>{team ? file.workspace : current ? "Anyone with the link" : "Link access"}</b>
          <small>
            {team ? "Workspace members" : current ? "Sign-in required" : "Only people added above"}
          </small>
        </span>
        <ChoiceMenu
          label={label}
          value={current}
          items={[{ key: "", label: team ? "No access" : "Restricted" }, ...roles]}
          container={dialog}
          choose={(key) => void change(key, undefined, team)}
          disabled={busy}
        />
      </section>
    );
  }
  return (
    <dialog className="cloud-share share-sheet" ref={dialog} aria-labelledby="share-heading" onCancel={close}>
      <header>
        <h2 id="share-heading">Share “{file.title || "Untitled"}”</h2>
        <button aria-label="Close" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (valid && (await change(role, email))) {
            setAdded(email);
            setAddress("");
            setRole("viewer");
          }
        }}
      >
        <input
          required
          type="email"
          disabled={busy}
          maxLength={254}
          placeholder="Add by email"
          aria-label="Email address"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setAdded("");
            fail("");
          }}
        />
        {!!email && (
          <>
            {" "}
            <ChoiceMenu
              label="New collaborator role"
              items={roles}
              value={role}
              choose={(key) => setRole(key as Role)}
              container={dialog}
              disabled={busy}
            />
            <button className="cloud-primary" disabled={busy || !valid}>
              Add
            </button>
          </>
        )}
      </form>
      {duplicate ? (
        <p>This person already has access.</p>
      ) : email ? (
        <p>Adding someone won’t send an email.</p>
      ) : (
        recent && (
          <p className="added-person" role="status">
            <span>
              {recent.name || recent.email} can{" "}
              {recent.role === "viewer" ? "view" : recent.role === "commenter" ? "comment" : "edit"}.
            </span>
            <a
              className="email-draft"
              title="Open email draft"
              aria-label={"Email link to " + recent.email}
              href={
                "mailto:" +
                encodeURIComponent(recent.email) +
                "?subject=" +
                encodeURIComponent("Shared with you · " + file.title) +
                "&body=" +
                encodeURIComponent(
                  "I’ve shared “" +
                    file.title +
                    "” with you on Inkwrite. Sign in with " +
                    recent.email +
                    " to open it.\n\n" +
                    url,
                )
              }
            >
              <Mail size={14} />
              Email link
            </a>
          </p>
        )
      )}
      {error && <p role="alert">{error}</p>}
      <section className="people-list">
        <section className="access-line">
          {avatar === undefined ? <i /> : <Face name={name || "Writer"} avatar={avatar} />}
          <span>
            <b>{name} (you)</b>
            <small>{user?.email}</small>
          </span>
          <small>Owner</small>
        </section>
        {file.grants.map((g) => (
          <section key={g.id} className="access-line">
            <Face name={g.name || g.email} avatar={g.avatar} />
            <span title={g.email}>
              <b>{g.name || g.email}</b>
              {g.name && <small>{g.email}</small>}
            </span>
            {removing === g.id ? (
              <>
                <button className="remove-grant" disabled={busy} onClick={() => void change("", g.email)}>
                  Remove
                </button>
                <button className="choice-trigger" onClick={() => remove("")}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <ChoiceMenu
                  label={"Access for " + g.email}
                  items={roles}
                  value={g.role}
                  choose={(value) => void change(value, g.email)}
                  container={dialog}
                  disabled={busy}
                />
                <button
                  className="share-icon"
                  title="Remove access"
                  aria-label={"Remove access for " + g.email}
                  disabled={busy}
                  onClick={() => remove(g.id)}
                >
                  <UserMinus size={16} />
                </button>
              </>
            )}
          </section>
        ))}
      </section>
      {removing && (file.link || file.team) && (
        <p role="status">Removing direct access won’t override link or workspace access.</p>
      )}
      <section className="general-access">
        {file.workspace && access(true)}
        {access(false)}
      </section>
      <footer>
        <button
          className={email ? "cloud-button copy-link" : "cloud-primary copy-link"}
          aria-live="polite"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              copy(true);
            } catch {
              fail("Copy the link from the address bar.");
            }
          }}
        >
          {copied ? (
            <>
              <Check size={16} />
              Copied
            </>
          ) : (
            <>
              <Link2 size={16} />
              Copy link
            </>
          )}
        </button>
      </footer>
    </dialog>
  );
}
