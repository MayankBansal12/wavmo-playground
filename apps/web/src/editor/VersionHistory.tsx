import type { JSONContent } from "@tiptap/react";
import { Check, ChevronLeft, ChevronRight, Copy, History, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { fontFaces } from "./fonts";
import { renderDocument } from "./render";
import { docKey, describe, load, type DraftInfo } from "./store";
import { BASE_CSS, BUILT_IN_VIEWS } from "./views";
import "./history.css";

type Props = {
  theme:string;
  id: string;
  doc: JSONContent;
  conflict: boolean;
  restore: (doc: JSONContent) => void;
  prepare: (doc: JSONContent) => Promise<void>;
  close: () => void;
};

// A history preview must never start a widget or contact a remote image server.
function inert(node: JSONContent): JSONContent {
  if (node.type === "htmlBlock" || (node.type === "image" && !node.attrs?.src?.startsWith("data:"))) {
    const text = node.type === "htmlBlock" ? "Interactive HTML block" : "External image";
    return { type: "paragraph", content: [{ type: "text", text: "[" + text + "]" }] };
  }
  return node.content ? { ...node, content: node.content.map(inert) } : node;
}

// Derive text from the source, since copying rendered MathML flattens fractions
// and a drawing rendered as an image loses its labels.
export function plainText(node: JSONContent, math?:string[]): string {
  const childText=(child:JSONContent)=>plainText(child,math);
  if(math && node.attrs?.latex) {
    math.push(node.attrs.latex);
    return "\uFFFC";
  }
  const attrs = node.attrs ?? {};
  const children = node.content ?? [];
  switch (node.type) {
    case "text": return node.text ?? "";
    case "tableRow": return children.map(childText).join("\t");
    case "table": case "tableCell": case "tableHeader": return children.map(childText).join("\n");
    case "hardBreak": return "\n";
    case "horizontalRule": return "---";
    case "mathInline": return "$" + attrs.latex + "$";
    case "mathBlock": return "$$" + attrs.latex + "$$";
    case "drawing": {
      const elements: {text?:string; isDeleted?:boolean}[] = attrs.scene?.elements ?? [];
      const labels = elements.filter(el => !el.isDeleted && el.text).map(el => el.text);
      return labels.length ? "[Drawing] " + labels.join(" · ") : "[Drawing]";
    }
    case "image": return attrs.alt || "[Image]";
    case "htmlBlock": return "[HTML block]";
    case "taskItem": return (attrs.checked ? "[x] " : "[ ] ") + children.map(childText).join("\n");
    case "bulletList": return children.map(child => "• " + childText(child)).join("\n");
    case "orderedList": return children.map((child, i) => ((attrs.start ?? 1) + i) + ". " + childText(child)).join("\n");
    case "paragraph": case "heading": case "codeBlock": return children.map(childText).join("");
    default: return children.map(childText).join(node.type === "doc" ? "\n\n" : "\n");
  }
}

function previewPage(doc: JSONContent, theme:string) {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
    <style>${fontFaces}${BASE_CSS}${BUILT_IN_VIEWS[0].css}
    .doc{padding:6%}.doc a{pointer-events:none}.doc .changed{background:#e5f0ff;box-shadow:0 0 0 5px #e5f0ff;border-radius:3px}
    ${theme==="Dark" ? `
    :root{color-scheme:dark}
    body{background:#282b30;color:#e3e5ea}
    .doc h1+p{color:#bfc2cc}.doc li::marker,.doc a{color:#9fb5ff}
    .doc pre,.doc code{background:#1a1c20;border-color:#41454e}
    .doc .drawing img{filter:invert(.91) hue-rotate(180deg)}
    .doc .changed{background:#334466;box-shadow:0 0 0 5px #334466}
    .doc .hljs-keyword,.doc .hljs-literal {color:#efa3ee}
    .doc .hljs-title,.doc .hljs-function .hljs-title {color:#88b4fb}
    .doc .hljs-string {color:#a6dfc0}
    ` : theme==="Sepia" ? "body{background:#fff9ef;color:#47372a}.doc h1+p{color:#826f58}" : ""}
    </style>${renderDocument(inert(doc))}`;
}

type Version = DraftInfo & { count?: number; draft?: boolean; checkpoint?:boolean };

// Group only identical documents, never just matching titles or excerpts.
// Read one at a time to bound memory when versions contain large images.
async function readHistory(id:string, doc: JSONContent) {
  const [drafts, versions] = await Promise.all([load<DraftInfo[]>(docKey(id,"draftIndex")), load<DraftInfo[]>(docKey(id,"historyIndex"))]);
  const list = [...(drafts ?? []), ...(versions ?? [])].sort((a, b) => b.date - a.date);
  const current: Version = { id: "", date: 0, ...describe(doc) };
  if (!list.length) return [current];
  const groups = new Map<string, Version>();
  async function fingerprint(copy: JSONContent) {
    const data = new TextEncoder().encode(JSON.stringify(copy));
    return new Uint8Array(await crypto.subtle.digest("SHA-256", data)).join("-");
  }
  groups.set(await fingerprint(doc), current);
  for (const entry of list) {
    const copy = await load<JSONContent>(entry.id);
    if (!copy) continue;
    const key = await fingerprint(copy);
    const existing = groups.get(key);
    const draft = entry.id.startsWith("draft-");
    if (existing) {
      existing.count = (existing.count ?? 1) + 1;
      existing.draft ||= draft;
      existing.checkpoint ||= entry.id.startsWith("writing-");
    } else groups.set(key, { ...entry, draft });
  }
  return [...groups.values()];
}

export function VersionHistory({ theme, id, doc, conflict, restore, close, prepare }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const dismiss = () => { dialog.current?.close(); close(); };
  const [entries, setEntries] = useState<Version[]>();
  const [selection, select] = useState<DraftInfo>({ id: "", date: 0, ...describe(doc) });
  const [preview, show] = useState<JSONContent>();
  const [error, fail] = useState("");
  const [copied, setCopied] = useState(false);
  const page = useMemo(() => preview && previewPage(preview,theme), [preview,theme]);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    let cancelled = false;
    readHistory(id, doc).then(items => { if (!cancelled) setEntries(items); })
      .catch(() => fail("Couldn’t read saved versions."));
    return () => { cancelled = true; };
  }, [id, doc]);

  useEffect(() => {
    dialog.current?.querySelector("nav [aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [selection, entries]);

  useEffect(() => {
    let cancelled = false;
    const read = async () => {
      const copy = selection.id ? await load<JSONContent>(selection.id) : doc;
      if (!copy) throw new Error();
      if (selection.id) await prepare(copy);
      if (!cancelled) show(copy);
    };
    read().catch(() => { if (!cancelled) fail("Couldn’t open this copy."); });
    return () => { cancelled = true; };
  }, [selection, doc, prepare]);

  function choose(entry: DraftInfo) {
    if (selection.id === entry.id) return;
    fail("");
    show(undefined);
    setCopied(false);
    select(entry);
  }

  async function copyText() {
    const content = frame.current?.contentDocument;
    if (!content || !preview) return;
    try {
      await navigator.clipboard.writeText(content.getSelection()?.toString() || plainText(preview));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { fail("Select the text in the preview and use Copy."); }
  }

  const current: Version = { id: "", date: 0, ...describe(doc) };
  const index = entries?.findIndex(entry => entry.id === selection.id) ?? 0;
  const label = (entry: Version) => {
    if (!entry.id) return conflict ? "This tab’s draft" : entry.checkpoint ? "Current document · Saved version" : "Current document";
    if(entry.id.startsWith("writing-")) return "Writing version";
    return entry.draft ? "Separate draft" : entry.id.startsWith("drawing-") ? "Before drawing edit" : "Before replacement";
  };
  return <dialog className="versions" ref={dialog} aria-label="Version history" onCancel={dismiss}
    onClick={e => { if (e.target === e.currentTarget) dismiss(); }}>
    <div className="version-layout">
      <header><History size={18}/>Version history
        {entries && entries.length > 2 && <div className="version-steps">
          <button aria-label="Previous version" disabled={index <= 0} onClick={() => choose(entries[index-1])}><ChevronLeft size={16}/></button>
          <span>{index+1} / {entries.length}</span>
          <button aria-label="Next version" disabled={index >= entries.length-1} onClick={() => choose(entries[index+1])}><ChevronRight size={16}/></button>
        </div>}
        <button aria-label="Close version history" onClick={dismiss}><X size={18}/></button>
      </header>
      <nav aria-label="Saved versions">
        {(entries ?? [current]).map(entry =>
          <button key={entry.id} aria-pressed={selection.id === entry.id} onClick={() => choose(entry)}>
            <small>{label(entry)}{entry.count && " · " + entry.count + " copies"}</small>
            <strong>{entry.title || entry.preview || "Blank document"}</strong>
            {entry.title && entry.preview && entry.title !== entry.preview && <span>{entry.preview}</span>}
            {!!entry.date && <time title={new Date(entry.date).toLocaleString()}>
              {new Date(entry.date).toLocaleString(undefined,{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"})}
            </time>}
          </button>)}
        {(!entries || entries.length === 1) && <p>{entries ? "Copies appear as you write, edit a drawing, replace the document or make conflicting edits in another tab." : "Loading…"}</p>}
      </nav>
      <section>
        {error && <p role="alert">{error}</p>}
        {page && <iframe title="Read-only preview" ref={frame} sandbox="allow-same-origin" srcDoc={page}
          onLoad={() => {
            const content = frame.current?.contentDocument;
            if (!content) return;
            content.querySelectorAll("a").forEach(a => a.removeAttribute("href"));
            content.addEventListener("keydown", e => { if (e.key === "Escape") dismiss(); });
            if (selection.index == null) return;
            const block = content.querySelector(".doc")?.children[selection.index];
            block?.classList.add("changed");
            block?.scrollIntoView({ block: "center" });
          }}/>}
      </section>
      <footer>
        <span>{!selection.id ? "Read-only preview" : conflict
          ? "Only this tab’s draft will change. The shared document stays as it is."
          : "Restoring keeps a copy of your current document."}</span>
        <button onClick={copyText} disabled={!preview}>{copied ? <Check size={16}/> : <Copy size={16}/>}{copied ? "Copied" : "Copy text"}</button>
        {selection.id && <button className="restore-version" disabled={!preview} onClick={() => preview && restore(preview)}>
          <RotateCcw size={15}/>{conflict ? "Restore to this draft" : "Restore this version"}
        </button>}
      </footer>
    </div>
  </dialog>;
}
