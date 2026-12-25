import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { ChoiceMenu } from "./ChoiceMenu";
import { previewPage } from "../editor/historyPreview";
import { closeHistory } from "@tiptap/pm/history";
import { getVersion, sendableSteps } from "prosemirror-collab";
import { useConvex, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { History, RotateCcw, X } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { RestoreStep, review, type Entry } from "./history";
import type { OpenDocument } from "./Share";
import "./versions.css";

const stamp = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const palette = ["#305bb5", "#a24624", "#157764", "#8139a8", "#b43170", "#986500"];
type Version = { key: string; label: string; version: number; entry?: Entry; legacy?: Id<"revisions"> };
type Preview = Awaited<ReturnType<typeof review>> & { at: number; key: string };

export function Versions({
  file,
  editor,
  close,
  theme,
}: {
  theme: string;
  file: OpenDocument;
  editor: Editor;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const id = file.id;
  const client = useConvex();
  const { results, status, loadMore } = usePaginatedQuery(
    api.activity.timeline,
    { id },
    { initialNumItems: 32 },
  );
  const legacy = useQuery(api.activity.history, { id });
  const loadLegacy = useMutation(api.activity.version);
  const [selected, select] = useState<string>();
  const [compare, setCompare] = useState("");
  const [plain, setPlain] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [confirmedKey, setConfirmedKey] = useState("");
  const [error, fail] = useState("");
  const [retry, refresh] = useState(0);
  // Keep colours consistent when the most recent author changes.
  const authors = [...new Set(results.map((e) => e.writer))].sort();
  const writers = new Map(
    authors.map((writer, i) => [writer, palette[i] ?? `hsl(${Math.round(i * 137.508) % 360} 62% 42%)`]),
  );
  const entries = new Map<string, Entry>();
  const versions: Version[] = results.map((entry) => {
    entries.set(entry.id, entry);
    return { key: entry.id, version: entry.version, label: stamp.format(entry.time), entry };
  });
  const oldest = results.at(-1);
  if (oldest && status === "Exhausted")
    versions.push({
      key: "base",
      version: oldest.start,
      label: oldest.start === 1 ? "Initial document" : "Before tracking",
    });
  const earlier = (legacy ?? []).map((v) => ({
    key: v.id,
    version: v.version,
    label: stamp.format(v.time),
    legacy: v.id,
  }));
  const choice: Version | undefined =
    [...versions, ...earlier].find((v) => v.key === selected) ?? versions[0] ?? earlier[0];
  const latest = results[0]?.version;
  const other = versions.find((v) => v.key === compare && v.key !== choice?.key);
  const from = other?.version ?? choice?.entry?.start ?? choice?.version;
  const to = choice?.version;
  const revision = choice?.legacy;
  const key = [choice?.key, from, to, latest, retry].join("/");
  const ready = preview?.key === key ? preview : undefined;
  const matchesCurrent = useEditorState({
    editor,
    selector: ({ editor }) => !!ready && editor.state.doc.eq(ready.target),
  });
  const comparing = !revision && to !== from;
  const showChanges = comparing && !plain;
  const page = useMemo(
    () => (ready && !showChanges ? previewPage(ready.target.toJSON(), theme, true) : undefined),
    [ready, showChanges, theme],
  );
  const people = new Map<string, Entry>();
  for (const group of ready?.contributors ?? []) {
    const entry = entries.get(group);
    if (entry) people.set(entry.writer, entry);
  }
  function tint(entry?: Entry) {
    return { "--writer": entry && writers.get(entry.writer) } as CSSProperties;
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (to === undefined || from === undefined) return;
    let cancelled = false;
    fail("");
    setConfirmedKey("");
    async function open(target: number, compareTo: number) {
      const snapshot = await client.query(api.writing.getSnapshot, { id });
      if (cancelled) return;
      if (!snapshot.content) throw Error();
      const at = snapshot.version;
      const head = editor.schema.nodeFromJSON(JSON.parse(snapshot.content));
      if (revision) {
        const json = await loadLegacy({ revision });
        if (!json || cancelled) throw Error();
        const doc = editor.schema.nodeFromJSON(JSON.parse(json));
        doc.check();
        setPreview({ at, key, target: doc, parts: [], contributors: [], changed: false });
      } else {
        const result = await review(head, at, target, compareTo, (after, through) => {
          if (cancelled) throw Error();
          return client.query(api.activity.changes, { id, after, through });
        });
        if (!cancelled) setPreview({ at, key, ...result });
      }
    }
    void open(to, from).catch(() => {
      if (!cancelled) fail("Couldn’t load the full version. Try again before restoring.");
    });
    return () => {
      cancelled = true;
    };
  }, [key, id, to, from, revision, client, editor, loadLegacy]);
  useEffect(() => {
    if (!ready || !scroll.current) return;
    const first = scroll.current.querySelector<HTMLElement>("ins, del");
    scroll.current.scrollTop = first ? Math.max(0, first.offsetTop - 80) : 0;
  }, [ready, plain]);
  function restore() {
    if (
      !ready ||
      editor.isDestroyed ||
      getVersion(editor.state) !== ready.at ||
      sendableSteps(editor.state)
    ) {
      setConfirmedKey("");
      fail("The document changed. Wait for your edits to save and refresh this preview.");
      return;
    }
    // Tiptap suppresses updates for an identical replacement, which would
    // otherwise strand a pending collaboration step with nothing to sync.
    if (editor.state.doc.eq(ready.target)) {
      setConfirmedKey("");
      return;
    }
    const step = new RestoreStep(0, editor.state.doc.content.size, ready.target.slice(0));
    editor.view.dispatch(closeHistory(editor.state.tr).step(step));
    editor.view.dispatch(closeHistory(editor.state.tr));
    close();
    // The menu may have opened before the user ever focused the manuscript.
    // Wait for the modal to release focus so keyboard undo reaches this editor.
    requestAnimationFrame(() => {
      if (!editor.isDestroyed) editor.view.focus();
    });
  }
  function row(v: Version) {
    const e = v.entry;
    return (
      <button
        key={v.key}
        className="cloud-version"
        aria-pressed={choice?.key === v.key}
        style={tint(e)}
        onClick={() => {
          select(v.key);
          setCompare("");
          setPlain(false);
          setConfirmedKey("");
        }}
      >
        <strong>{v.label}</strong>
        {e && (
          <span>
            <i />
            {e.name}
            {e.mine ? " (you)" : ""}
            {e.version === latest && <small>Current</small>}
          </span>
        )}
      </button>
    );
  }
  return (
    <dialog className="cloud-history" aria-label="Version history" ref={dialog} onCancel={close}>
      <header>
        <History size={19} />
        <h2>Version history</h2>
        <button aria-label="Close" onClick={close}>
          <X size={19} />
        </button>
      </header>
      {choice ? (
        <div className="versions-layout">
          <nav aria-label="Saved versions">
            {versions.map(row)}
            {(status === "CanLoadMore" || status === "LoadingMore") && (
              <button
                className="cloud-button"
                disabled={status === "LoadingMore"}
                onClick={() => loadMore(32)}
              >
                Load earlier versions
              </button>
            )}
            {earlier.length > 0 && status === "Exhausted" && (
              <>
                <p>Earlier checkpoints</p>
                {earlier.map(row)}
              </>
            )}
          </nav>
          <section className="versions-review" aria-label="Version preview">
            <div className="versions-tools">
              <strong>{choice.label}</strong>
              {choice.entry && (
                <label>
                  Compare with
                  <ChoiceMenu
                    label="Compare with"
                    value={other?.key ?? ""}
                    container={dialog}
                    choose={(key) => {
                      setCompare(key);
                      setPlain(false);
                    }}
                    items={[
                      { key: "", label: "Previous version" },
                      ...versions
                        .filter((v) => v.key !== choice.key && v.version !== choice.entry?.start)
                        .map((v) => ({
                          key: v.key,
                          label:
                            v.version === latest
                              ? "Current version"
                              : v.label + (v.entry ? " · " + v.entry.name : ""),
                        })),
                    ]}
                  />
                </label>
              )}
            </div>
            {comparing && (
              <div className="versions-legend">
                <button onClick={() => setPlain(!plain)}>
                  {plain ? "Show changes" : "View selected version"}
                </button>
                {showChanges &&
                  [...people.values()].map((e) => (
                    <span key={e.writer} style={tint(e)}>
                      <i />
                      {e.name}
                    </span>
                  ))}
              </div>
            )}
            <div
              className={page && !error ? "versions-page" : "versions-paper"}
              ref={scroll}
              aria-live="polite"
            >
              {error ? (
                <div role="alert">
                  {error}{" "}
                  <button className="cloud-button" onClick={() => refresh((n) => n + 1)}>
                    Refresh
                  </button>
                </div>
              ) : !ready ? (
                <p>Loading version…</p>
              ) : showChanges ? (
                <>
                  {!ready.parts.some((p) => p.kind) && (
                    <p>
                      {ready.changed ? "Formatting, layout or embedded content changed." : "No net changes."}
                    </p>
                  )}
                  {ready.parts.map(({ text, kind, group }, index) => {
                    if (!kind) return text;
                    const Tag = kind === "added" ? "ins" : "del";
                    const writer = entries.get(group!);
                    return (
                      <Tag
                        key={index}
                        style={tint(writer)}
                        title={(writer?.name ?? "Writer") + (kind === "added" ? " added" : " removed")}
                      >
                        {text}
                      </Tag>
                    );
                  })}
                </>
              ) : (
                <iframe
                  title="Read-only preview"
                  sandbox="allow-same-origin"
                  srcDoc={page}
                  onLoad={(event) => {
                    const doc = event.currentTarget.contentDocument;
                    doc?.querySelectorAll("a").forEach((a) => a.removeAttribute("href"));
                    doc?.addEventListener("keydown", (e) => {
                      if (e.key === "Escape") close();
                    });
                  }}
                />
              )}
            </div>
            <footer>
              {ready && !matchesCurrent && confirmedKey === key ? (
                <>
                  <span>Replace the document for everyone? The current version stays in history.</span>
                  <button className="cloud-button" onClick={() => setConfirmedKey("")}>
                    Cancel
                  </button>
                  <button className="cloud-primary" onClick={restore}>
                    Restore for everyone
                  </button>
                </>
              ) : (
                <>
                  <span>
                    {showChanges ? (
                      <>
                        <u>Added</u> · <s>Removed</s> · Oldest to newest
                      </>
                    ) : revision ? (
                      "Saved before author tracking"
                    ) : (
                      "Selected version"
                    )}
                  </span>
                  {ready &&
                    !error &&
                    ready.at > choice.version &&
                    (matchesCurrent ? (
                      <span role="status">Matches the current document</span>
                    ) : (
                      <button className="cloud-primary" onClick={() => setConfirmedKey(key)}>
                        <RotateCcw size={15} />
                        Restore this version
                      </button>
                    ))}
                </>
              )}
            </footer>
          </section>
        </div>
      ) : (
        <p className="versions-empty">
          {legacy && status === "Exhausted" ? "Your first saved edit will appear here." : "Loading history…"}
        </p>
      )}
    </dialog>
  );
}
