import { Face } from "./Avatar";
import { scenes } from "@/editor/examples";
import { batchUpdates } from "./batching";
import { useTiptapSync } from "@convex-dev/prosemirror-sync/tiptap";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { useQuery, useMutation, useConvexConnectionState } from "convex/react";
import { sendableSteps, getVersion } from "prosemirror-collab";
import { useEffect, useMemo, useRef, useState } from "react";
import { Menu } from "@base-ui/react/menu";
import { imageUpload } from "@/editor/blocks/image";
import { summarize } from "@/editor/store";
import { Activity } from "./Activity";
import { Pending } from "./Opening";
import { DisplayName } from "./DisplayName";
import { endSession } from "./logout";
import { Drafts, Recovery } from "./Recovery";
import {
  Ellipsis,
  History,
  MessageSquare,
  Printer,
  ArrowLeft,
  Baseline,
  LoaderCircle,
  CloudOff,
  Search,
  Share2,
  PanelLeft,
} from "lucide-react";
import type { Editor as Tiptap, JSONContent, AnyExtension } from "@tiptap/core";
import { api } from "../../convex/_generated/api";
import { Editor } from "@/editor/Editor";
import { Chat } from "@/editor/Chat";
import { Appearance, useAppearance } from "@/editor/Appearance";
import { Ink } from "@/components/Ink";
import { installPrint } from "@/editor/print";
import type { AttachedImage } from "@/editor/vision";
import { presence, usePeers } from "./Presence";
import { Share, type OpenDocument } from "./Share";
import "@/editor/workspace.css";

export default function Document({ documentKey }: { documentKey: string }) {
  const { user } = useAuth();
  const [switching, setSwitching] = useState(false);
  const [error, showError] = useState("");
  const name = useQuery(api.users.myName);
  const file = useQuery(api.documents.open, { key: documentKey });
  const remember = useMutation(api.documents.organize);
  useEffect(() => {
    if (file?.link && file.permission !== "owner")
      void remember({ id: file.id }).catch(() => {
        /* Access may have changed. */
      });
  }, [file?.link, file?.permission, file?.id, remember]);
  if (file === undefined || name === undefined) return <Pending />;
  if (!file)
    return (
      <main className="cloud-center">
        <h1>You don’t have access</h1>
        <p>Signed in as {user?.email}. Ask the owner to share this document with that address.</p>
        <Drafts account={user!.id} file={documentKey} />
        <button
          className="cloud-primary"
          disabled={switching}
          onClick={async () => {
            setSwitching(true);
            try {
              await endSession();
              location.replace("/docs/" + documentKey);
            } catch {
              showError("Couldn’t switch accounts. Please try again.");
              setSwitching(false);
            }
          }}
        >
          {switching ? "Signing out…" : "Use another account"}
        </button>
        {error && <p role="alert">{error}</p>}
        <a className="cloud-subtle" href="/docs">
          Back to documents
        </a>
      </main>
    );
  if (file.permission === "viewer" || file.permission === "commenter")
    return <View key={file.permission} file={file} />;
  if (!name && (file.permission === "editor" || file.team || file.link || file.grants.length))
    return (
      <main className="cloud-center">
        <DisplayName cancel={() => location.assign("/docs")} saved={() => {}} />
      </main>
    );
  return <Sync key={file.permission} file={file} />;
}

function View({ file }: { file: OpenDocument }) {
  const current = useQuery(api.writing.getSnapshot, { id: file.id });
  const initial = useMemo(
    () => (current?.content ? (JSON.parse(current.content) as JSONContent) : null),
    [current?.content],
  );
  if (!initial) return <Pending />;
  return <Writing file={file} initial={initial} failed={false} />;
}

function Sync({ file }: { file: OpenDocument }) {
  const [failed, setFailed] = useState(false);
  const sync = useTiptapSync(api.writing, file.id, { onSyncError: () => setFailed(true) });
  const extension = useMemo(() => sync.extension && batchUpdates(sync.extension), [sync.extension]);
  if (!extension || !sync.initialContent) return <Pending />;
  return (
    <Writing file={file} initial={sync.initialContent as JSONContent} extension={extension} failed={failed} />
  );
}

function Writing({
  file,
  initial,
  extension,
  failed,
}: {
  file: OpenDocument;
  initial: JSONContent;
  extension?: AnyExtension;
  failed: boolean;
}) {
  const { user } = useAuth();
  const name = useQuery(api.users.myName);
  const avatar = useQuery(api.users.myAvatar);
  const readOnly = file.permission === "viewer" || file.permission === "commenter";
  const rename = useMutation(api.documents.rename);
  const [editor, ready] = useState<Tiptap | null>(null);
  const instance = useRef<Tiptap | null>(null);
  const [pending, setPending] = useState(false);
  const [doc, setDoc] = useState(initial);
  const [sharing, showShare] = useState(false);
  const [renaming, setRename] = useState(false);
  const [format, setFormat] = useState(false);
  const [outline, setOutline] = useState(false);
  const [search, setSearch] = useState(false);
  const [chat, setChat] = useState(false);
  const [ask, setAsk] = useState(0);
  const [image, setImage] = useState<AttachedImage>();
  const [message, notify] = useState("");
  const slot = useRef<HTMLDivElement>(null);
  const appearance = useAppearance();
  const connection = useConvexConnectionState();
  const shared = file.permission !== "owner" || !!(file.link || file.team || file.grants.length);
  const peers = usePeers(file.id, shared && name && connection.isWebSocketConnected ? editor : null);
  const collaboration = useMemo(
    () => ({ extensions: extension ? [extension, presence(false)] : [presence(true)], readOnly, ready }),
    [extension, readOnly],
  );
  const title = file.title || summarize({ content: doc.content?.slice(0, 3) }).title;
  useEffect(() => {
    const original = document.title;
    document.title = title + " · Inkwrite";
    return () => {
      document.title = original;
    };
  }, [title]);
  const upload = useMutation(api.media.upload);
  const [uploading, setUploading] = useState(0);
  const [activity, setActivity] = useState<"Comments" | "Version history">();
  useEffect(() => {
    if (!editor || readOnly) return;
    const notice = (event: Event) => notify((event as CustomEvent<string>).detail);
    window.addEventListener("inkwrite:notice", notice);
    imageUpload.set(editor, async (src) => {
      setUploading((n) => n + 1);
      try {
        const blob = await (await fetch(src)).blob();
        const id = await upload({ id: file.id, bytes: await blob.arrayBuffer(), contentType: blob.type });
        return "/media/" + id;
      } finally {
        setUploading((n) => n - 1);
      }
    });
    return () => {
      imageUpload.delete(editor);
      window.removeEventListener("inkwrite:notice", notice);
    };
  }, [editor, readOnly, file.id, upload]);
  const version = () => {
    if (!editor) return "loading";
    return String(getVersion(editor.state)) + "+" + (sendableSteps(editor.state)?.steps.length ?? 0);
  };
  useEffect(() => installPrint(() => instance.current), []);
  useEffect(() => {
    if (!editor || !readOnly) return;
    const incoming = editor.schema.nodeFromJSON(initial);
    if (editor.state.doc.eq(incoming)) return;
    const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, incoming.content);
    editor.view.dispatch(tr.setMeta("rebased", 0).setMeta("addToHistory", false));
    setDoc(initial);
  }, [initial, editor, readOnly]);
  useEffect(() => {
    if (!editor || readOnly) return;
    const status = () => setPending(!!sendableSteps(editor.state));
    editor.on("transaction", status);
    status();
    const find = (e: KeyboardEvent) => {
      if (!readOnly && (e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        setSearch(true);
      }
    };
    window.addEventListener("keydown", find);
    return () => {
      editor.off("transaction", status);
      window.removeEventListener("keydown", find);
    };
  }, [editor, readOnly]);
  const state = failed
    ? "Sync error"
    : !connection.isWebSocketConnected
      ? "Offline · Reconnecting…"
      : readOnly
        ? file.permission === "viewer"
          ? "View only"
          : "Comment only"
        : pending || uploading || !editor
          ? "Saving…"
          : "Saved";
  const resume = () => editor?.commands.focus();
  return (
    <div
      className="app desk mode-write cloud-desk"
      style={appearance.style}
      data-theme={appearance.prefs.theme}
      data-viewing={readOnly}
    >
      <div className="desk-main">
        <header className="topbar">
          <div className="topbar-side">
            <a
              className="brand"
              href={file.space ? "/docs?space=" + file.space : "/docs"}
              aria-label="All documents"
            >
              <ArrowLeft size={18} />
            </a>
            <div className="title-slot">
              {renaming ? (
                <input
                  autoFocus
                  enterKeyHint="done"
                  className="doc-name"
                  defaultValue={file.title || (title === "Untitled" ? "" : title)}
                  placeholder="Untitled"
                  maxLength={96}
                  aria-label="Document name"
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.currentTarget.value = file.title;
                      e.currentTarget.blur();
                    }
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    setRename(false);
                    if (e.target.value !== file.title && e.target.value !== title)
                      void rename({ id: file.id, title: e.target.value }).catch(() =>
                        notify("Couldn’t save this name."),
                      );
                  }}
                />
              ) : (
                <button
                  className="doc-name"
                  title={title}
                  disabled={readOnly}
                  onClick={() => setRename(true)}
                >
                  {title}
                </button>
              )}
            </div>
            <i className="pill-divider" />
            {!readOnly && (
              <button
                className="brand"
                title="Format"
                aria-label="Format"
                aria-pressed={format}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setFormat(!format)}
              >
                <Baseline size={17} />
                <span>Format</span>
              </button>
            )}
            <Appearance {...appearance} resume={resume} />
            <Menu.Root modal={false}>
              <Menu.Trigger className="brand" aria-label="Document menu">
                <Ellipsis size={17} />
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner sideOffset={8} className="file-position">
                  <Menu.Popup className="menu-list" data-theme={appearance.prefs.theme}>
                    {file.permission !== "commenter" && (
                      <Menu.Item onClick={() => setActivity("Comments")}>
                        <MessageSquare size={16} />
                        Comments
                      </Menu.Item>
                    )}
                    {!readOnly && (
                      <Menu.Item onClick={() => setActivity("Version history")}>
                        <History size={16} />
                        Version history
                      </Menu.Item>
                    )}
                    {!readOnly && (
                      <Menu.Item onClick={() => setOutline(true)}>
                        <PanelLeft size={16} />
                        Outline
                      </Menu.Item>
                    )}
                    {!readOnly && (
                      <Menu.Item onClick={() => setSearch(true)}>
                        <Search size={16} />
                        Find and replace
                      </Menu.Item>
                    )}
                    <Menu.Item onClick={() => window.print()}>
                      <Printer size={16} />
                      Print / Save as PDF
                    </Menu.Item>
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          </div>
          <span
            className="cloud-state"
            data-phase={state === "Saved" ? "idle" : state === "Saving…" ? "saving" : "notice"}
            role="status"
            title={state}
            aria-label={state}
          >
            {failed || !connection.isWebSocketConnected ? (
              <CloudOff size={16} />
            ) : state === "Saving…" ? (
              <LoaderCircle size={15} />
            ) : null}
            <span>{state}</span>
          </span>
          <div className="cloud-actions">
            <div className="cloud-people">
              {peers.slice(0, 4).map((p) => (
                <span key={p.key} title={p.name}>
                  <Face name={p.name} avatar={p.avatar} size={28} />
                </span>
              ))}
            </div>
            {!readOnly && !chat && (
              <button className="cloud-button" aria-label="Ask Ink" onClick={() => setChat(true)}>
                <Ink size={18} />
                Ask Ink
              </button>
            )}
            {file.permission === "commenter" && (
              <button className="cloud-button" onClick={() => setActivity("Comments")}>
                <MessageSquare size={16} />
                Comment
              </button>
            )}
            {file.permission === "owner" && (
              <button
                className="cloud-button share-document"
                aria-label="Share"
                onClick={() => showShare(true)}
              >
                <Share2 size={15} />
                <span>Share</span>
              </button>
            )}
          </div>
        </header>
        {!name && (sharing || (activity === "Comments" && file.permission !== "viewer")) && (
          <DisplayName
            cancel={() => {
              showShare(false);
              setActivity(undefined);
            }}
            saved={() => {}}
          />
        )}
        {activity && editor && (name || activity !== "Comments" || file.permission === "viewer") && (
          <Activity
            theme={appearance.prefs.theme}
            mode={activity}
            file={file}
            editor={editor}
            close={() => setActivity(undefined)}
          />
        )}
        {sharing && name && (
          <Share avatar={avatar} file={{ ...file, title }} close={() => showShare(false)} />
        )}
        <Drafts account={user!.id} file={file.id} />
        {editor && !readOnly && <Recovery editor={editor} account={user!.id} file={file.id} />}
        {failed && (
          <div role="alert" className="save-error">
            Sync failed. Keep this tab open and copy unsaved changes before reloading.
          </div>
        )}
        {message && (
          <button className="cloud-button" onClick={() => notify("")}>
            {message} ×
          </button>
        )}
        <div className="review-slot" ref={slot} />
        <Editor
          initial={doc}
          collaboration={collaboration}
          instance={instance}
          pinned={format}
          active
          onChange={setDoc}
          ask={() => {
            setChat(true);
            setAsk((n) => n + 1);
          }}
          focus={false}
          outline={outline}
          closeOutline={() => setOutline(false)}
          search={search}
          closeSearch={() => setSearch(false)}
          find={() => setSearch(true)}
          showSample={() => {
            if (editor?.isEmpty && !readOnly) editor.chain().focus().setContent(scenes.Research).run();
          }}
        />
      </div>
      {chat && !readOnly && (
        <Chat
          image={image}
          setImage={setImage}
          version={version}
          reviewSlot={slot}
          ask={ask}
          fileId={"cloud/" + user!.id + "/" + file.id}
          title={title}
          instance={instance}
          doc={doc}
          close={() => setChat(false)}
          library={false}
          focusInput
          notify={notify}
        />
      )}
    </div>
  );
}
