import type { JSONContent } from "@tiptap/react";
// A tiny key-value store on IndexedDB: documents with images and drawings
// quickly outgrow localStorage's few megabytes.
const db = new Promise<IDBDatabase>((resolve, reject) => {
  // Keep the original database name so existing documents and history stay accessible.
  const req = indexedDB.open("wavmo-editor", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("kv");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

export async function load<T>(key: string): Promise<T | undefined> {
  const store = (await db).transaction("kv").objectStore("kv");
  return new Promise((resolve, reject) => {
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

// Resolves only once the write is committed. Writes commit in the order they start.
export async function save(key: string, value: unknown): Promise<void> {
  const tx = (await db).transaction("kv", "readwrite");
  tx.objectStore("kv").put(value, key);
  return done(tx);
}

export const WELCOME_REVISION = "welcome";

// Read the document and its revision in one transaction. Older documents have
// no revision until their first write with this version of the editor.
export async function readDocument(id: string, initial?: JSONContent) {
  const store = (await db).transaction("kv", initial ? "readwrite" : "readonly").objectStore("kv");
  const doc = store.get(docKey(id, "doc"));
  const version = store.get(docKey(id, "revision"));
  // Seed once, even if two tabs arrive together. A file card without content
  // is an existing blank document and must stay blank.
  let seeded = false;
  if (initial) {
    const file = store.get("file:" + id);
    file.onsuccess = () => {
      if (file.result || doc.result || version.result) return;
      store.add(initial, docKey(id, "doc"));
      store.add(WELCOME_REVISION, docKey(id, "revision"));
      store.add({ id, ...summarize(initial) }, "file:" + id);
      seeded = true;
    };
  }
  return new Promise<{ doc: JSONContent | undefined; revision: string }>((resolve, reject) => {
    store.transaction.oncomplete = () => resolve({
      doc: seeded ? initial : doc.result,
      revision: seeded ? WELCOME_REVISION : version.result ?? "",
    });
    store.transaction.onabort = () => reject(store.transaction.error);
  });
}

export async function writeDocument(id: string, doc: JSONContent, base: string, next: string, draftKey: string, previous?: JSONContent, baseline?: JSONContent) {
  const tx = (await db).transaction("kv", "readwrite");
  const store = tx.objectStore("kv");
  let conflict = false;
  return new Promise<boolean>((resolve, reject) => {
    const version = store.get(docKey(id, "revision"));
    version.onsuccess = () => {
      if (version.result === next) return; // Replaying a completed pagehide write.
      // Keep the copy and its index in the same transaction as the replacement.
      function remember(indexKey: string, id: string, copy: JSONContent, against: JSONContent) {
        store.put(copy, id);
        const index = store.get(indexKey);
        index.onsuccess = () => {
          const entries: DraftInfo[] = index.result ?? [];
          const entry = { id, date: Date.now(), ...describe(copy, against) };
          store.put([entry, ...entries.filter(d => d.id !== id)], indexKey);
        };
      }
      if (previous) {
        const snapshot = "snapshot-" + next;
        remember(docKey(id, "historyIndex"), snapshot, previous, doc);
        store.put(snapshot, docKey(id, "previous"));
      }
      conflict = (version.result ?? "") !== base;
      if (conflict && baseline) {
        // Compare with the text this writer started from. Another tab might
        // have changed an earlier heading in the shared copy in the meantime.
        remember(docKey(id, "draftIndex"), draftKey, doc, baseline);
      } else if (conflict) {
        const main = store.get(docKey(id, "doc"));
        main.onsuccess = () => remember(docKey(id, "draftIndex"), draftKey, doc, main.result);
      } else {
        store.put(doc, docKey(id, "doc"));
        updateFile(store, id, summarize(doc));
        store.put(next, docKey(id, "revision"));
      }
    };
    tx.oncomplete = () => resolve(conflict);
    tx.onabort = () => reject(tx.error ?? new Error("Write aborted"));
  });
}


export type DraftInfo = { id: string; date: number; preview: string; title?: string; index?: number };

export async function previousDocument(id: string) {
  const backup = await load<JSONContent | string>(docKey(id,"previous"));
  return typeof backup === "string" ? load<JSONContent>(backup) : backup;
}

export function blockText(node: JSONContent): string {
  return collectText(node);
}

function collectText(node:JSONContent, math?:string[]):string {
  if (node.text) return node.text;
  if (node.attrs?.latex) {
    if(!math) return node.attrs.latex;
    if(math.length<16) math.push(node.attrs.latex.length<=1000 ? node.attrs.latex : "");
    return "\uFFFC";
  }
  if (node.type === "hardBreak") return "\n";
  if (node.type === "drawing") return "[Drawing]";
  if (node.type === "image") return node.attrs?.alt || "[Image]";
  if (node.type === "htmlBlock") return "[HTML block]";
  return node.content?.map(child=>collectText(child,math)).join(["heading","paragraph"].includes(node.type ?? "") ? "" : " ") ?? "";
}

function formatNames(node: JSONContent): string[] {
  const styles: Record<string, string> = { bold: "Bold", italic: "Italic", underline: "Underline",
    strike: "Strikethrough", code: "Code", link: "Link" };
  const names = (node.marks ?? []).map(mark => styles[mark.type] ??
    (mark.type === "fontSize" ? mark.attrs?.value + " px" : mark.attrs?.value ?? mark.type));
  if (node.attrs?.lineSpacing) names.push("Line spacing "+node.attrs.lineSpacing);
  if (node.attrs?.textAlign) names.push("Align " + node.attrs.textAlign);
  if (node.type === "heading") names.push("Heading " + node.attrs?.level);
  return names.concat((node.content ?? []).flatMap(formatNames));
}

export function describe(doc: JSONContent, against?: JSONContent) {
  const blocks = doc.content ?? [];
  const lines = blocks.map(blockText);
  const title = (lines.find(s => s.trim()) || "Blank document").slice(0, 100);
  if (!against) return { title, preview: "" };
  const other = against.content ?? [];
  const old = other.map(blockText);
  let index = lines.findIndex((line, i) => line !== old[i]);
  // An inserted blank line often precedes the actual writing.
  if (index >= 0 && !lines[index] && lines[index + 1]) index++;
  // Prefer text changes over incidental differences in mark attributes.
  if (index < 0) {
    index = blocks.findIndex((b, i) => other[i] && JSON.stringify(formatNames(b)) !== JSON.stringify(formatNames(other[i])));
    if (index < 0) index = blocks.findIndex((b, i) => JSON.stringify(b) !== JSON.stringify(other[i]));
    if (index >= 0 && other[index] && ["heading", "paragraph", "blockquote"].includes(blocks[index].type ?? "")) {
      const before = new Set(formatNames(other[index]));
      const names = [...new Set(formatNames(blocks[index]))].filter(name => !before.has(name));
      const preview = ["Formatting changed", ...names, lines[index]].filter(Boolean).join(" · ");
      return { title, preview, index };
    }
  }
  if (index < 0) return { title, preview: "" };
  const line = lines[index];
  let start = 0;
  while (start < line.length && line[start] === old[index]?.[start]) start++;
  start = start > 50 ? start - 25 : 0;
  const preview = (start ? "…" : "") + line.slice(start, start + 100) || "Blank line";
  return { title, preview, index };
}

// Keep the original document at its existing keys. History indexes and
// bookmarks are per document, while unique snapshot IDs can remain global.
export const docKey = (id:string, key:string) => id === "main" ? key : id + "/" + key;

export type FileInfo = {
  id:string; title:string; excerpt:string; modified:number; kind:"text"|"drawing"|"code"|"math";
  name?:string; folder?:string; starred?:boolean; archived?:boolean; preview?:{heading:string; math:string[]};
};
export type FilePatch = Partial<Pick<FileInfo,"name"|"folder"|"starred"|"archived">>;

export function summarize(doc:JSONContent) {
  const parts:string[] = [];
  const math:string[]=[];
  for (const block of doc.content ?? []) {
    const text = collectText(block,math).trim();
    if(!parts.length && block.type==="table") parts.push("Table");
    if(!parts.length && block.type==="mathBlock" && text) parts.push("Equation");
    if (text) parts.push(text.slice(0,300));
    if (parts.join(" ").length >= 300) break;
  }
  const [first="",...rest] = parts;
  const heading = first.slice(0,72).trimEnd();
  // File names remain editable plain text. Keep short symbols readable
  // without putting a typeset fraction inside a truncated toolbar button.
  let index=0;
  const title = heading.replaceAll("\uFFFC",()=>{
    const source=math[index++] ?? "";
    const simple=source.replace(/\^([0-9]+)(?![0-9])/g,(_,n:string)=>[...n].map(d=>"⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)]).join(""));
    return simple && simple.length<32 && !/[\\{}_^]/.test(simple) ? simple : "Equation";
  }).replace(/^\[(Drawing|Image|HTML block)\]$/, "$1") || "Untitled";
  const kinds = new Set(doc.content?.map(n => n.type));
  const kind:FileInfo["kind"] = kinds.has("drawing") ? "drawing" : kinds.has("codeBlock") ? "code" : kinds.has("mathBlock") ? "math" : "text";
  const preview=math.length ? {heading,math} : undefined;
  return {title, preview, excerpt:[first.slice(heading.length), ...rest].join("\n").trim().slice(0,225), modified:Date.now(), kind};
}

function updateFile(store:IDBObjectStore, id:string, patch:Partial<FileInfo>) {
  const key = "file:"+id;
  const request = store.get(key);
  request.onsuccess = () => store.put({...request.result,...patch,id},key);
}

export async function files() {
  const store = (await db).transaction("kv").objectStore("kv");
  const request = store.getAll(IDBKeyRange.bound("file:", "file:\uffff"));
  return new Promise<FileInfo[]>((resolve,reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function editFile(id:string, patch:FilePatch) {
  const tx = (await db).transaction("kv","readwrite");
  updateFile(tx.objectStore("kv"),id,patch);
  return done(tx);
}

function done(tx:IDBTransaction) {
  return new Promise<void>((resolve,reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Couldn’t save document details."));
  });
}

// Supply a card for an existing pre-library document, or the first blank page.
export async function ensureFile(id:string, doc:JSONContent) {
  const tx = (await db).transaction("kv","readwrite");
  const store = tx.objectStore("kv");
  const key = "file:"+id;
  const req = store.get(key);
  let file:FileInfo;
  req.onsuccess = () => {
    file = req.result ?? {id,...summarize(doc)};
    if (!req.result) store.add(file,key);
  };
  await done(tx);
  return file!;
}

export async function createFile(doc:JSONContent, patch:FilePatch={}) {
  const id = crypto.randomUUID();
  const tx = (await db).transaction("kv","readwrite");
  const store = tx.objectStore("kv");
  store.add({id,...summarize(doc),...patch}, "file:"+id);
  store.add(doc, docKey(id,"doc"));
  store.add(crypto.randomUUID(),docKey(id,"revision"));
  await done(tx);
  return id;
}

type LocalVersion = {
  doc: JSONContent;
  index: number;
  kind: "drawing" | "writing";
  token: string;
  date: number;
};

// The main autosave holds the page *after* a cut. Preserve any unfinished
// history transaction separately so a reload can still recover the old text.
export async function saveVersion(id:string, doc:JSONContent, index:number, kind:LocalVersion["kind"]) {
  const version = {doc, index, kind, token:crypto.randomUUID(), date:Date.now()};
  const key = docKey(id, "wavmo.version.") + version.token;
  const backup = () => {
    try { sessionStorage.setItem(key, JSON.stringify(version)); } catch { /* IndexedDB is primary. */ }
  };
  window.addEventListener("pagehide", backup);
  try {
    await commitVersion(id, version);
    try { sessionStorage.removeItem(key); } catch { /* Already committed. */ }
  } catch (error) {
    backup();
    throw error;
  } finally {
    window.removeEventListener("pagehide", backup);
  }
}

export async function recoverVersions(id: string) {
  const prefix = docKey(id, "wavmo.version.");
  let keys: string[];
  try { keys = Object.keys(sessionStorage).filter(key => key.startsWith(prefix)); }
  catch { return; }
  for (const key of keys) {
    let version: LocalVersion | null;
    try { version = JSON.parse(sessionStorage.getItem(key) ?? "null"); }
    catch { continue; }
    if (!version || key !== prefix + version.token || !/^[a-f0-9-]{36}$/.test(version.token) ||
        !["drawing","writing"].includes(version.kind) || version.doc?.type !== "doc") continue;
    await commitVersion(id, version);
    sessionStorage.removeItem(key);
  }
}

// Keep a bounded series of whole-document checkpoints. Automatic pruning
// never touches conflict drafts or copies made before a replacement.
async function commitVersion(id:string, {doc,index,kind,token,date}:LocalVersion) {
  const tx = (await db).transaction("kv","readwrite");
  const store = tx.objectStore("kv");
  const key = docKey(id,"historyIndex");
  const list = store.get(key);
  list.onsuccess = () => {
    const prefix = kind+"-";
    const snapshot = prefix + token;
    // The previous tab may have committed after its pagehide backup.
    if (list.result?.some((item: DraftInfo) => item.id === snapshot)) return;
    const entry:DraftInfo = {id:snapshot,date,title:describe(doc).title,index,
      preview:kind==="drawing" ? blockText(doc.content?.[index-1] ?? {}).slice(0,80) || "Drawing"
        : blockText(doc.content?.[index] ?? {}).slice(-90)};
    let count=0;
    const entries:DraftInfo[] = [entry,...(list.result ?? [])].sort((a,b)=>b.date-a.date);
    store.put(doc,snapshot);
    store.put(entries.filter(item=>{
      if(!item.id.startsWith(prefix) || ++count<=(kind==="drawing" ? 12 : 20)) return true;
      store.delete(item.id);
      return false;
    }),key);
  };
  return done(tx);
}

// Check and write in one IndexedDB transaction. A stale tab can keep typing
// into a separate conversation, but cannot replace newer turns or preferences.
export async function saveChat(key:string,base:string|undefined,next:import("./conversation").Thread) {
  const tx=(await db).transaction("kv","readwrite");
  const store=tx.objectStore("kv");
  const read=store.get(key);
  let conflict=false;
  read.onsuccess=()=>{
    const current=read.result as import("./conversation").Thread|undefined;
    if(!current || current.revision===base) {
      // Another tab may have appended a recovery conversation since load.
      const known=new Set([next.id,...(next.archive??[]).map(c=>c.id)]);
      const added=current?.archive?.filter(c=>!known.has(c.id))??[];
      const archive=[...added,...(next.archive??[]).map(item=>
        current?.archive?.find(c=>c.id===item.id && c.recovery)??item)];
      store.put({...next,archive},key);
      return;
    }
    conflict=true;
    const prior=current.archive?.find(c=>base && c.recovery===base);
    const copy={id:prior?.id??crypto.randomUUID(),turns:next.turns,draft:next.draft,
      skipDocument:next.skipDocument,starter:next.starter,context:next.context,reference:next.reference,recovery:next.revision};
    store.put({...current,archive:[copy,...(current.archive??[]).filter(c=>c!==prior)]},key);
  };
  await done(tx);
  return conflict;
}
