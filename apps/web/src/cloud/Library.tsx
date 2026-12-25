import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { Menu } from "@base-ui/react/menu";
import {
  Archive,
  ArrowUpRight,
  LayoutGrid,
  List,
  UserRound,
  ArchiveRestore,
  Check,
  ChevronDown,
  Ellipsis,
  FileText,
  Folder,
  FolderInput,
  LogOut,
  Pencil,
  Plus,
  Users,
  Search,
  Star,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Face } from "./Avatar";
import { Pending } from "./Opening";
import { DisplayName } from "./DisplayName";
import { endSession } from "./logout";
import { EditorLogo } from "@/editor/EditorLogo";
import "@/editor/workspace.css";

type File = FunctionReturnType<typeof api.documents.list>[number];
type Panel = { kind: "New workspace" | "Members" } | { kind: "Rename" | "Move to folder"; file: File };
function Popup({ children }: { children: React.ReactNode }) {
  return (
    <Menu.Portal>
      <Menu.Positioner align="end" sideOffset={6} className="file-position">
        <Menu.Popup className="menu-list">{children}</Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  );
}

export default function Library() {
  const { user } = useAuth();
  const avatar = useQuery(api.users.myAvatar);
  const [rows, setRows] = useState(false);
  const [valid, setValid] = useState(false);
  const name = useQuery(api.users.myName);
  const [afterName, askName] = useState<() => void>();
  function withName(done: () => void) {
    if (name) done();
    else askName(() => done);
  }
  const docs = useQuery(api.documents.list);
  const spaces = useQuery(api.spaces.list);
  const create = useMutation(api.documents.create);
  const organize = useMutation(api.documents.organize);
  const rename = useMutation(api.documents.rename);
  const createSpace = useMutation(api.spaces.create);
  const invite = useMutation(api.spaces.invite);
  const respond = useMutation(api.spaces.respond);
  const [query, search] = useState("");
  const [filter, select] = useState("All");
  const [folder, chooseFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel, show] = useState<Panel>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [selected, choose] = useState(() => new URLSearchParams(location.search).get("space"));
  const available = spaces?.filter((s) => s.accepted) ?? [];
  const space = available.find((s) => s.id === selected) ?? available.find((s) => s.personal);
  function switchTo(id: Id<"spaces">) {
    choose(id);
    select("All");
    chooseFolder("");
    search("");
    history.replaceState(history.state, "", "/docs?space=" + id);
  }
  function close() {
    show(undefined);
    setError("");
  }
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    setValid(false);
    el.querySelector("input")?.select();
    return () => el.close();
  }, [panel]);
  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof ConvexError ? String(e.data) : "Couldn’t save this change. Try again.");
    } finally {
      setBusy(false);
    }
  }
  if (!spaces || !docs || !space || name === undefined || avatar === undefined)
    return <Pending />;
  const here = docs.filter((d) => d.space === space.id || (!d.space && space.personal));
  const folders = Array.from(
    new Set(here.filter((d) => !d.archived && d.folder).map((d) => d.folder)),
  ).sort();
  const activeFolder = folders.includes(folder) ? folder : "";
  const visible = here.filter(
    (d) =>
      (filter === "Archived" ? d.archived : !d.archived) &&
      (filter !== "Shared" || d.shared || d.sharedByMe) &&
      (filter !== "Starred" || d.star) &&
      (!activeFolder || activeFolder === d.folder) &&
      d.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const empty = here.length === 0;
  function start(template?: "Journal" | "Research" | "Engineering") {
    void run(async () => {
      const id = await create({ space: space!.id, template });
      location.assign("/docs/" + id);
    });
  }
  const newDoc = (
    <button className="cloud-primary new-file" disabled={busy} onClick={() => start()}>
      <Plus size={17} />
      Start a new document
    </button>
  );
  const examples = (
    <section className="examples">
      <h2>Start from an example</h2>
      <div>
        {(["Journal", "Research", "Engineering"] as const).map((kind) => (
          <button key={kind} disabled={busy} onClick={() => start(kind)}>
            <span aria-hidden className={"mini-book " + kind}>
              <i>{kind === "Journal" ? "Aa" : kind === "Research" ? "∑" : "{ }"}</i>
            </span>
            {kind}
            <ArrowUpRight size={16} />
          </button>
        ))}
      </div>
    </section>
  );
  return (
    <main className="cloud-library">
      {afterName && (
        <DisplayName
          current={name}
          cancel={() => askName(undefined)}
          saved={() => {
            askName(undefined);
            afterName();
          }}
        />
      )}
      <header>
        <a className="cloud-logo" href="/docs" aria-label="Inkwrite home">
          <EditorLogo />
        </a>
        {available.length > 1 && (
          <Menu.Root>
            <Menu.Trigger className="workspace-name">
              {space.name}
              <ChevronDown size={15} />
            </Menu.Trigger>
            <Popup>
              {available.map((s) => (
                <Menu.Item key={s.id} onClick={() => switchTo(s.id)}>
                  {s.id === space.id && <Check size={15} />}
                  {s.name}
                </Menu.Item>
              ))}
              {!space.personal && space.owner && (
                <Menu.Item onClick={() => withName(() => show({ kind: "Members" }))}>
                  <Users size={15} />
                  Manage members
                </Menu.Item>
              )}
              <Menu.Item onClick={() => withName(() => show({ kind: "New workspace" }))}>
                <Plus size={15} />
                New workspace
              </Menu.Item>
            </Popup>
          </Menu.Root>
        )}
        <Menu.Root>
          <Menu.Trigger aria-label="Account" title={user?.email} className="cloud-avatar">
            <Face name={name || "Writer"} avatar={avatar} size={38} />
          </Menu.Trigger>
          <Popup>
            <div className="cloud-account">
              <strong>{name}</strong>
              {user?.email}
            </div>
            <Menu.Item onClick={() => askName(() => () => {})}>
              <UserRound size={15} />
              Profile
            </Menu.Item>
            <Menu.Item onClick={() => withName(() => show({ kind: "New workspace" }))}>
              <Plus size={15} />
              New workspace
            </Menu.Item>
            <Menu.Item onClick={() => location.assign("/playground")}>
              <FileText size={15} />
              Playground
            </Menu.Item>
            <Menu.Item
              onClick={() =>
                void run(async () => {
                  await endSession();
                  location.replace("/docs");
                })
              }
            >
              <LogOut size={15} />
              Sign out
            </Menu.Item>
          </Popup>
        </Menu.Root>
      </header>
      {spaces
        .filter((s) => !s.accepted)
        .map((s) => (
          <div className="cloud-invite" key={s.id}>
            <strong>{s.inviter ? s.inviter + " invited you to " + s.name : "Join " + s.name + "?"}</strong>
            <button
              className="cloud-button"
              disabled={busy}
              onClick={() => void run(() => respond({ space: s.id, accept: false }))}
            >
              Decline
            </button>
            <button
              className="cloud-primary"
              disabled={busy}
              onClick={() =>
                withName(
                  () =>
                    void run(async () => {
                      await respond({ space: s.id, accept: true });
                      switchTo(s.id);
                    }),
                )
              }
            >
              Join
            </button>
          </div>
        ))}
      {empty ? (
        <section className="first-library">
          <h1>What will you write?</h1>
          {newDoc}
          {examples}
        </section>
      ) : (
        <>
          <div className="shelf-title">
            <h1>Documents</h1>
            {newDoc}
          </div>
          <section className="shelf-controls">
            {(here.length >= 4 || query) && (
              <aside className="cloud-filter">
                <label>
                  <Search size={16} />
                  <input
                    aria-label="Search documents"
                    type="search"
                    value={query}
                    placeholder="Search documents"
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
              </aside>
            )}
            <div className="shelf-options">
              {(
                [
                  ["All", FileText],
                  ["Starred", Star],
                  ["Shared", Users],
                  ["Archived", Archive],
                ] as const
              ).map(([f, Icon]) => (
                <button
                  key={f}
                  aria-label={f}
                  title={f}
                  aria-pressed={filter === f && !activeFolder}
                  onClick={() => {
                    select(f);
                    chooseFolder("");
                  }}
                >
                  <Icon size={16} />
                  <span>{f === "Archived" ? "Archive" : f}</span>
                </button>
              ))}
              {folders.length > 0 && (
                <Menu.Root>
                  <Menu.Trigger className="folder-toggle" aria-label="Folders" aria-pressed={!!activeFolder}>
                    <Folder size={16} />
                    <span>{activeFolder || "Folders"}</span>
                    <ChevronDown size={13} />
                  </Menu.Trigger>
                  <Popup>
                    {folders.map((folder) => (
                      <Menu.Item
                        key={folder}
                        onClick={() => {
                          chooseFolder(folder);
                          select("All");
                        }}
                      >
                        <Folder size={15} />
                        {folder}
                      </Menu.Item>
                    ))}
                  </Popup>
                </Menu.Root>
              )}
              <button
                className="switch-layout"
                aria-label={rows ? "Grid view" : "List view"}
                onClick={() => setRows(!rows)}
              >
                {rows ? <LayoutGrid size={17} /> : <List size={18} />}
              </button>
            </div>
          </section>
        </>
      )}
      {error && !panel && <p role="alert">{error}</p>}
      {!empty && !visible.length && (
        <div className="cloud-empty">
          <FileText size={27} />
          {query
            ? "No matching documents"
            : filter === "Shared"
              ? "Shared documents appear here."
              : filter === "Starred"
                ? "Star a document to find it here."
                : filter === "Archived"
                  ? "No archived documents."
                  : "No active documents."}
        </div>
      )}
      <section data-multiple={here.length > 1} className={rows ? "documents rows" : "documents"}>
        {visible.map((d) => (
          <article className="file-card" key={d.id}>
            <a className="open-card" href={"/docs/" + d.id} aria-label={d.title}>
              <div className="paper-preview" aria-hidden="true">
                <div>
                  <b>{d.title}</b>
                  {d.preview && d.preview !== d.title ? (
                    <p>
                      {d.preview.startsWith(d.title + "\n") ? d.preview.slice(d.title.length + 1) : d.preview}
                    </p>
                  ) : (
                    <span className="paper-lines" />
                  )}
                </div>
              </div>
              <div className="file-caption">
                <strong>
                  {d.star && <Star size={13} fill="currentColor" />}
                  {d.title}
                </strong>
                <small>
                  {(d.shared || d.sharedByMe) && <em>Shared</em>}
                  {d.folder && d.folder + " · "}
                  {new Date(d.updated).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </small>
              </div>
            </a>
            <Menu.Root>
              <Menu.Trigger className="file-more" aria-label={"Actions for " + d.title}>
                <Ellipsis size={18} />
              </Menu.Trigger>
              <Popup>
                <Menu.Item onClick={() => void run(() => organize({ id: d.id, star: !d.star }))}>
                  <Star size={15} />
                  {d.star ? "Unstar" : "Star"}
                </Menu.Item>
                {!d.shared && (
                  <Menu.Item onClick={() => show({ kind: "Rename", file: d })}>
                    <Pencil size={15} />
                    Rename
                  </Menu.Item>
                )}
                <Menu.Item onClick={() => show({ kind: "Move to folder", file: d })}>
                  <FolderInput size={15} />
                  Move to folder
                </Menu.Item>
                <Menu.Item onClick={() => void run(() => organize({ id: d.id, archived: !d.archived }))}>
                  {d.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                  {d.archived ? "Restore" : "Archive for me"}
                </Menu.Item>
              </Popup>
            </Menu.Root>
          </article>
        ))}
      </section>
      {!empty && !query && !activeFolder && filter === "All" && examples}
      {panel && (
        <dialog className="cloud-share" ref={dialog} aria-labelledby="library-panel" onCancel={close}>
          <header>
            <h2 id="library-panel">{panel.kind === "Members" ? space.name + " members" : panel.kind}</h2>
            <button aria-label="Close" onClick={close}>
              <X size={18} />
            </button>
          </header>
          <form
            key={panel.kind}
            onInput={(e) => {
              const input = e.currentTarget.querySelector("input")!;
              setValid(
                input.validity.valid &&
                  !!input.value.trim() &&
                  (panel.kind !== "Members" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.value.trim())),
              );
            }}
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const value = String(new FormData(form).get("value") || "").trim();
              void run(async () => {
                if (panel.kind === "Members") {
                  await invite({ space: space.id, email: value });
                  form.reset();
                  setValid(false);
                  return;
                }
                if (panel.kind === "New workspace") {
                  const id = await createSpace({ name: value });
                  switchTo(id);
                  show({ kind: "Members" });
                  return;
                }
                if (panel.kind === "Move to folder") await organize({ id: panel.file.id, folder: value });
                if (panel.kind === "Rename") await rename({ id: panel.file.id, title: value });
                close();
              });
            }}
          >
            <input
              name="value"
              required={panel.kind === "Members" || panel.kind === "New workspace"}
              aria-label={panel.kind}
              defaultValue={
                panel.kind === "Rename"
                  ? panel.file.title
                  : panel.kind === "Move to folder"
                    ? panel.file.folder
                    : ""
              }
              maxLength={panel.kind === "New workspace" ? 56 : panel.kind === "Members" ? 254 : 96}
              type={panel.kind === "Members" ? "email" : "text"}
              list={panel.kind === "Move to folder" ? "folders" : undefined}
              placeholder={
                panel.kind === "Members"
                  ? "Email address"
                  : panel.kind === "New workspace"
                    ? "Workspace name"
                    : panel.kind === "Rename"
                      ? "Use first line"
                      : "New or existing folder"
              }
            />
            <datalist id="folders">
              {folders.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </datalist>
            <button
              className="cloud-primary"
              disabled={busy || (!valid && (panel.kind === "Members" || panel.kind === "New workspace"))}
            >
              {panel.kind === "Members" ? "Invite" : panel.kind === "New workspace" ? "Create" : "Save"}
            </button>
          </form>
          {panel.kind === "Move to folder" && (
            <p>Leave empty to remove the folder. Folders are private to you.</p>
          )}
          {panel.kind === "Members" && (
            <>
              <p>
                Invitations appear in Inkwrite when a member signs in. Only documents you share with the
                workspace are visible to the team.
              </p>
              {space.members.map((m) => (
                <div key={m.email}>
                  <span>
                    {m.email} · {m.accepted ? "Member" : "Invited"}
                  </span>
                  <button
                    className="cloud-button"
                    disabled={busy}
                    onClick={() => void run(() => invite({ space: space.id, email: m.email, remove: true }))}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </dialog>
      )}
    </main>
  );
}
