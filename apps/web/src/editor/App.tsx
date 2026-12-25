import { Ink } from "@/components/Ink";
import { installPrint } from "./print";
import { Printer, Download, LayoutGrid, Plus, PanelLeft as PanelIcon, Scan, Minimize2, Search } from "lucide-react";
import { EditorLogo } from "./EditorLogo";
import { Menu } from "@base-ui/react/menu";
import { ChevronDown, FilePlus2, BookOpen, Baseline, History, RotateCcw, HardDrive } from "lucide-react";
import { closeHistory } from "@tiptap/pm/history";
import { getSchema, type Editor as TiptapEditor, type JSONContent } from "@tiptap/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Appearance, useAppearance } from "./Appearance";
import { loadDrawingEditor } from "./blocks/drawing";
import { syncTextSelection } from "./links";
import { Editor, extensions, readingPosition, type ReadingPosition, type WritingPosition } from "./Editor";
import { blankDoc, sampleDoc } from "./sample";
import { VersionHistory } from "./VersionHistory";
import { saveVersion, previousDocument, ensureFile, editFile, createFile, summarize, type FileInfo } from "./store";
import { useDocSaver } from "./useDocSaver";
import { Library, Rail } from "./Library";
import { prepareImagesForDownload } from "./blocks/imageGeometry";
import { renderDocument } from "./render";
import { BUILT_IN_VIEWS, viewPage } from "./views";
import { Chat } from "./Chat";
import type { AttachedImage } from "./vision";
import "./workspace.css";

// A block still being created when the page closed (an empty drawing, formula
// or HTML block) is dropped on load instead of reopening its editor.
const EMPTY_WHEN_MISSING: Record<string, string> = { drawing: "svg", mathBlock: "latex", mathInline: "latex", htmlBlock: "html" };

function withoutEmptyBlocks(node: JSONContent): JSONContent {
  if (!node.content) return node;
  const content = node.content.filter(n => {
    if (n.type === "drawing" && n.attrs?.scene?.elements?.length) return true;
    return !(n.type && n.type in EMPTY_WHEN_MISSING && !n.attrs?.[EMPTY_WHEN_MISSING[n.type]]);
  }).map(withoutEmptyBlocks);
  // Paragraphs and headings may be empty; containers (the document, quotes, list items) need a paragraph.
  const canBeEmpty = node.type === "paragraph" || node.type === "heading";
  return { ...node, content: content.length || canBeEmpty ? content : [{ type: "paragraph" }] };
}

async function recoverSketches(node: JSONContent) {
  if (node.type === "drawing" && !node.attrs?.svg && node.attrs?.scene?.elements?.length) {
    try {
      const { drawingSvg } = await loadDrawingEditor();
      node.attrs.svg = await drawingSvg(node.attrs.scene);
    } catch {
      // The scene is the original. A missing preview must not hide the document.
    }
  }
  if (node.content) await Promise.all(node.content.map(recoverSketches));
}

const replacements = {
  blank: { label:"Start fresh", title:"Start a blank document?", Icon:FilePlus2 },
  sample: { label:"Load sample", title:"Load the sample?", Icon:BookOpen },
  restore: { label:"Restore", title:"Restore the previous document?", Icon:RotateCcw },
};
type Replacement = { action:keyof typeof replacements; doc:JSONContent };

function ReplaceDialog({action, conflict, respond}: {
  action:Replacement["action"]; conflict:boolean; respond:(accept:boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const finish = (accept:boolean) => {
    ref.current?.close();
    respond(accept);
  };
  const { Icon, title, label } = replacements[action];
  return <dialog ref={ref} className="replace-dialog" aria-labelledby="replace-title" aria-describedby="replace-detail"
      onCancel={event => { event.preventDefault(); finish(false); }}
      onClick={event => { if (event.target === event.currentTarget) finish(false); }}>
    <section>
      <div className="paper-mark"><Icon size={22} strokeWidth={1.65}/></div>
      <h2 id="replace-title">{title}</h2>
      <p id="replace-detail">{conflict
        ? "This replaces only your separate draft. The shared document stays as it is."
        : "This replaces your current document. You can undo or reopen it from Version history."}</p>
      <footer>
        <button onClick={() => finish(false)}>Cancel</button>
        <button onClick={() => finish(true)}>{label}</button>
      </footer>
    </section>
  </dialog>;
}

function lastDocument() {
  try { return sessionStorage.getItem("wavmo.current") || localStorage.getItem("wavmo.last") || "main"; }
  catch { return "main"; }
}

export function App() {
  const [fileId, open] = useState(lastDocument);
  const jump = useRef("");
  const [library, showLibrary] = useState(() => new URLSearchParams(location.search).get("workspace") === "documents");
  const [chat, showChat] = useState(() => !library && innerWidth > 900 && new URLSearchParams(location.search).get("chat") === "open");
  useEffect(() => {
    // A shared preview link can open a particular layout. Keep subsequent
    // reloads on the surface the writer actually chose.
    const url = new URL(location.href);
    if (!url.searchParams.has("workspace") && !url.searchParams.has("chat")) return;
    if (!library) url.searchParams.delete("workspace");
    if (!chat) url.searchParams.delete("chat");
    if (url.href !== location.href) window.history.replaceState(window.history.state, "", url);
  },[library,chat]);
  useEffect(() => {
    try {
      sessionStorage.setItem("wavmo.current", fileId);
      localStorage.setItem("wavmo.last", fileId);
    } catch { /* Keep the active document in memory if storage is restricted. */ }
  }, [fileId]);
  return <Workspace jump={jump} key={fileId} fileId={fileId} open={open} library={library} showLibrary={showLibrary} chat={chat} showChat={showChat} />;
}

type WorkspaceProps = {
  jump:React.MutableRefObject<string>;
  fileId:string; open:(id:string) => void;
  library:boolean; showLibrary:(show:boolean) => void;
  chat:boolean; showChat:(show:boolean) => void;
};

function Workspace({jump,fileId, open, library, showLibrary, chat, showChat}:WorkspaceProps) {
  const [file, setFile] = useState<FileInfo>();
  const [renaming, rename] = useState(false);
  const navigating = useRef(false);
  const [opening, setOpening] = useState<"loading" | "ready" | "failed">("loading");
  const [doc, setDoc] = useState<JSONContent>(blankDoc);
  const [pristine, setPristine] = useState(true);
  const instance = useRef<TiptapEditor | null>(null);
  useEffect(()=>installPrint(()=>instance.current),[]);
  const [image,setImage] = useState<AttachedImage>();
  const [switchCount, increment] = useState(0);
  const [resumeAt, setResumeAt] = useState<ReadingPosition>();
  const [request, setRequest] = useState<Replacement>();
  const [history, setHistory] = useState(false);
  const [previous, setPrevious] = useState<JSONContent>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [outline, setOutline] = useState(false);
  const [search, setSearch] = useState(false);
  const [focus, setFocus] = useState(false);
  const closeOutline = useCallback(() => setOutline(false), []);
  const closeSearch = useCallback(() => setSearch(false), []);
  const find = useCallback(() => {
    syncTextSelection(instance.current);
    if (matchMedia("(max-width:900px)").matches) setOutline(false);
    setSearch(true);
    document.querySelector<HTMLInputElement>(".find input")?.select();
  }, []);
  const toggleFocus = () => {
    syncTextSelection(instance.current);
    setSearch(false);
    setFocus(v => !v);
    instance.current?.view.focus();
    queueMicrotask(() => instance.current?.view.focus());
  };
  const appearance = useAppearance();
  const beforeLibrary = useRef<WritingPosition | undefined>(undefined);
  const bookmark = () => {
    if (library) return beforeLibrary.current;
    const editor = instance.current;
    if (!editor || editor.isDestroyed || !editor.state.selection.$head.parent.isTextblock) return;
    if (editor.view.dom.querySelector(".drawing-editor")) return;
    const { scroll, y } = readingPosition(editor);
    return { head: editor.state.selection.head, scroll, y };
  };
  const saver = useDocSaver(fileId, setError, bookmark);

  useEffect(() => {
    let cancelled = false;
    async function open() {
      await Promise.resolve();
      if (cancelled) return;
      const [stored, backup] = await Promise.all([saver.open(), previousDocument(fileId)]);
      if (stored !== undefined && stored?.type !== "doc") throw new Error("Invalid saved document");
      const info = await ensureFile(fileId, stored ?? blankDoc);
      if (cancelled) return;
      setFile(info);
      setPrevious(backup);
      if (stored) await recoverSketches(stored);
      if (cancelled) return;
      if (stored) {
        const content = withoutEmptyBlocks(stored);
        // Tiptap otherwise warns and silently substitutes an empty document.
        getSchema(extensions).nodeFromJSON(content);
        setDoc(content);
        setResumeAt(saver.resume());
        setPristine(false);
      }
      setOpening("ready");
    }
    open().catch(() => { if (!cancelled) setOpening("failed"); });
    return () => { cancelled = true; };
  }, []);

  // Blocks report problems (an unreadable image, say) through this event.
  useEffect(() => {
    const onNotice = (e: Event) => setError((e as CustomEvent<string>).detail);
    const backup = (event:Event) => {
      const {doc,index} = (event as CustomEvent).detail;
      void saveVersion(fileId,doc,index,"drawing").catch(()=>setError("Couldn’t save the previous diagram."));
    };
    window.addEventListener("inkwrite:before-drawing",backup);
    window.addEventListener("inkwrite:notice", onNotice);
    return () => {
      window.removeEventListener("inkwrite:notice", onNotice);
      window.removeEventListener("inkwrite:before-drawing",backup);
    };
  }, []);

  const lastWriting = useRef({time:Date.now(),size:0});
  const onChange = (next: JSONContent, change:{before:JSONContent; size:number; from:number; index:number; removed:number}|undefined) => {
    if(change) {
      const now=Date.now();
      const prior=lastWriting.current;
      // Preserve the state before substantial cuts, and checkpoint ordinary
      // writing at paragraph and time intervals without saving every key.
      const cut=change.removed>=16;
      const checkpoint=change.size>=60 && (Math.abs(change.size-prior.size)>=800 ||
        (now-prior.time>=120000 && change.size!==prior.size) ||
        (change.index!==change.from && change.size-prior.size>=60));
      if(cut || checkpoint) {
        lastWriting.current={time:now,size:change.size};
        void saveVersion(fileId,cut?change.before:next,change.index,"writing")
          .catch(()=>setError("Couldn’t save a writing version."));
      }
    }
    setNotice(undefined);
    setPristine(false);
    setDoc(next);
    saver.later(next);
  };

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 5200);
    return () => clearTimeout(timer);
  }, [notice]);

  const replaceDoc = (next: JSONContent, restoring = false) => {
    const editor = instance.current;
    if (!editor) return;
    setHistory(false);
    const before = editor.getJSON();
    // One history transaction keeps replacement reversible just like typing.
    editor.chain().command(({ tr }) => { closeHistory(tr); tr.setMeta("replaceDocument",true); return true; })
      .setContent(next).setTextSelection(1).run();
    editor.view.dispatch(closeHistory(editor.state.tr));
    if (!pristine) {
      setPrevious(before);
      setNotice(saver.conflict ? "Separate draft updated" : restoring ? "Version restored" : "Document replaced");
    }
    saver.replace(editor.getJSON(), pristine ? undefined : before);
    queueMicrotask(() => editor.view.focus());
    // When the file menu closes it can briefly take focus back from the page.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body || document.activeElement?.closest(".menu-list,.wordmark")) editor.view.focus();
      document.querySelector(".write-pane")?.scrollTo(0, 0);
    });
  };

  const resume = () => instance.current?.view.focus();

  async function openLatest() {
    const editor = instance.current;
    if (!editor) return;
    const position = readingPosition(editor);
    try {
      const latest = await saver.latest(recoverSketches);
      if (!latest) return;
      setDoc(withoutEmptyBlocks(latest));
      setNotice(undefined);
      setResumeAt(position);
      increment(n => n + 1);
    } catch (e) { setError("Couldn’t open the latest document. " + String(e)); }
  }

  useEffect(() => {
    if (request || renaming || library) return;
    // Check for nested controls before they dismiss themselves, so one
    // Escape closes only the innermost layer.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || history || (!focus && !search)) return;
      if ((e.target as Element).closest?.(".find") || document.querySelector(
        ".slash-menu,.slash-empty,.drawing-editor,.math-editor,.html-editor,.bubble-input,.format-panel,.appearance-panel,.menu-list"
      )) return;
      e.preventDefault();
      e.stopPropagation();
      if (search) setSearch(false);
      else toggleFocus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || history || e.defaultPrevented || (e.target as Element).closest?.(".desk-chat")) return;
      const mod = e.ctrlKey || e.metaKey;
      const target = e.target as Element;
      if (!target.closest?.(".drawing-editor,.math-editor,.html-editor,.bubble-input,.menu-list,.appearance-panel")) {
        if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
          e.preventDefault();
          find();
          return;
        }
        if (mod && e.shiftKey && e.code === "Period") {
          e.preventDefault();
          toggleFocus();
          return;
        }
      }
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [history, focus, search, request, renaming, library]);

  const centered = focus && !library;
  const summary = summarize({content:doc.content?.slice(0,4)});
  const title = file?.name || summary.title;
  const download = async () => {
    let snapshot;
    try {
      snapshot = await prepareImagesForDownload(doc);
    } catch {
      setError("Couldn’t export a cropped image. Try inserting the original from your device.");
      return;
    }
    const a = document.createElement("a");
    const html = viewPage(renderDocument(snapshot), BUILT_IN_VIEWS[0].css);
    a.href = URL.createObjectURL(new Blob([html], {type:"text/html"}));
    a.download = title.replace(/[\\/:*?"<>|]/g,"-") + ".html";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    resume();
  };
  const returnToPage = () => {
    showLibrary(false);
    if (matchMedia("(max-width:900px)").matches) showChat(false);
    requestAnimationFrame(resume);
  };
  const navigate = async (destination?:string, initial = blankDoc, folder?:string, name?:string) => {
    if (navigating.current) return;
    if (destination === fileId) return returnToPage();
    navigating.current = true;
    try {
      if (opening === "ready") await saver.leave();
      const next = destination ?? await createFile(initial, {folder,name});
      open(next);
      showLibrary(false);
      if (matchMedia("(max-width:900px)").matches) showChat(false);
    } catch (e) { setError(String(e)); }
    finally { navigating.current = false; }
  };
  const browse = () => {
    if (library) return returnToPage();
    syncTextSelection(instance.current);
    setSearch(false);
    beforeLibrary.current = bookmark();
    setOutline(false);
    showLibrary(true);
    showChat(false);
  };
  const focusChat = useRef(false);
  const menuFromWriting = useRef(false);
  const reviewSlot = useRef<HTMLDivElement>(null);
  const [ask,setAsk] = useState(0);
  // Opening the assistant narrows the writing column. Remember the visible
  // end of the passage before the line breaks change, in either direction.
  const passage = useRef<{pos:number; y:number} | null>(null);
  const rememberPassage = () => {
    passage.current=null;
    const editor=instance.current;
    if(!editor || editor.isDestroyed || innerWidth<=900) return;
    const pane=editor.view.dom.closest(".write-pane")!.getBoundingClientRect();
    const {from,to}=editor.state.selection;
    for(const pos of [from,to]) {
      const line=editor.view.coordsAtPos(pos);
      if(line.top>=pane.top && line.top<pane.bottom) {
        passage.current={pos,y:line.top};
        return;
      }
    }
  };
  const askSelection = () => {
    if(!chat) rememberPassage();
    focusChat.current=true;
    if (innerWidth<1270) setOutline(false);
    setAsk(n=>n+1);
    showChat(true);
  };
  const resumeAfterChat = useRef(false);
  useLayoutEffect(()=>{
    const anchor=passage.current;
    passage.current=null;
    const view=instance.current?.view;
    if(anchor && view) {
      const pane=view.dom.closest(".write-pane")!;
      const bounds=pane.getBoundingClientRect();
      const line=view.coordsAtPos(anchor.pos);
      const end=view.coordsAtPos(view.state.selection.to);
      const height=end.bottom-line.top;
      const target=height<bounds.height-48
        ? Math.min(anchor.y,bounds.bottom-height-24)
        : anchor.y;
      pane.scrollTop+=line.top-Math.max(bounds.top,target);
    }
    if(!chat && resumeAfterChat.current) {
      resumeAfterChat.current=false;
      const editor=instance.current;
      if(!editor || editor.isDestroyed) return;
      const {empty,$to}=editor.state.selection;
      if (!empty) {
        // Returning from a question should continue the passage, never
        // overwrite it. Shift+Down can include the next paragraph boundary.
        let end=$to.pos;
        if ($to.parent.isTextblock && !$to.parentOffset && $to.parent.content.size) {
          const boundary=editor.state.doc.resolve($to.before());
          if(boundary.nodeBefore?.isTextblock) end=boundary.pos-1;
        }
        editor.chain().setTextSelection(end).scrollIntoView().run();
      }
      editor.view.focus();
    }
  },[chat]);
  const toggleChat = () => {
    focusChat.current = !chat;
    if (!chat) {
      setAsk(0);
      syncTextSelection(instance.current);
      if (innerWidth < 1270) setOutline(false);
      setSearch(false);
    } else if (!library) resumeAfterChat.current=true;
    rememberPassage();
    showChat(!chat);
  };
  const chatButton = <button className="brand chat-toggle" aria-label="Ask Ink" title="Ask Ink, your AI writing assistant" aria-expanded={chat}
    onMouseDown={e => e.preventDefault()} onClick={toggleChat}><Ink size={21}/><span>Ask Ink</span></button>;
  const newDoc = () => void navigate();
  if (opening === "failed" && !library) return <div className="opening-document" role="alert">
    Couldn’t open this document.
    <button onClick={() => window.location.reload()}>Retry</button>
    <button onClick={browse}>All documents</button>
  </div>;
  if (opening === "loading") return <div className="opening-document" role="status">Opening document…</div>;

  return (
    <div className={`app desk mode-write${centered ? " focused-writing" : ""}${library ? " browsing" : ""}`}
      data-theme={appearance.prefs.theme} style={appearance.style}>
      {!centered && !library && <Rail create={newDoc} outline={outline} find={find} focus={toggleFocus}
        toggleOutline={() => { if (!outline && innerWidth < 1270) showChat(false); setOutline(!outline); }} />}
      {library && <Library theme={appearance.prefs.theme} current={opening === "ready" ? fileId : undefined} activeDoc={doc}
        currentName={opening === "ready" ? title : "Back"} navigate={navigate} back={returnToPage}
        openMatch={(id,term)=>{jump.current=term; void navigate(id);}}
        changed={info => {if (info.id === fileId) setFile(info);}} error={error} />}
      {opening === "ready" && <div className="desk-main" hidden={library}>
      <header className="topbar" onPointerDownCapture={() => syncTextSelection(instance.current)}>
        <div className="topbar-side">
          <Menu.Root modal={false} onOpenChange={(open, {reason}) => {
            if(!open && (reason==="escape-key" || reason==="trigger-press")) {
              const button=document.querySelector<HTMLButtonElement>(".wordmark");
              if (menuFromWriting.current) resume();
              else requestAnimationFrame(()=>button?.focus({preventScroll:true}));
            }
          }}>
            <Menu.Trigger className="brand wordmark" aria-label="Inkwrite" title="File menu"
              onPointerDownCapture={()=>{ menuFromWriting.current=!!instance.current?.view.hasFocus(); }}
              onKeyDownCapture={()=>{ menuFromWriting.current=false; }}>
              <EditorLogo />
              <ChevronDown size={13} />
            </Menu.Trigger>
            <Menu.Portal><Menu.Positioner align="start" sideOffset={16} className="file-position">
              <Menu.Popup finalFocus={false} className="menu-list" data-theme={appearance.prefs.theme}>
                <Menu.Item onClick={newDoc}><Plus size={16}/>New document</Menu.Item>
                {process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI && <Menu.Item onClick={()=>window.location.assign("/docs")}><LayoutGrid size={16}/>Cloud documents</Menu.Item>}
                <Menu.Group className="compact-actions">
                  <Menu.Item onClick={find}><Search size={16}/>Find and replace</Menu.Item>
                  <Menu.Item onClick={toggleFocus}><Scan size={16}/>Focus mode</Menu.Item>
                  <Menu.Separator className="menu-divider"/>
                </Menu.Group>
                <Menu.Item onClick={()=>window.print()}><Printer size={16}/>Print / Save as PDF</Menu.Item>
                <Menu.Item onClick={download}><Download size={16}/>Download HTML</Menu.Item>
                <Menu.Item onClick={() => setHistory(true)}><History size={16}/>Version history</Menu.Item>
                <Menu.Separator className="menu-divider"/>
                <Menu.Item onClick={() => pristine ? replaceDoc(blankDoc) : setRequest({action:"blank", doc:blankDoc})}>
                  <FilePlus2 size={16}/>Clear document…
                </Menu.Item>
                <Menu.Item onClick={() => pristine ? replaceDoc(sampleDoc) : setRequest({action:"sample", doc:sampleDoc})}>
                  <BookOpen size={16}/>Load the sample
                </Menu.Item>
                {previous && <Menu.Item onClick={() => setRequest({action:"restore", doc:previous})}>
                  <RotateCcw size={16}/>Restore previous document
                </Menu.Item>}
                <div className="save-status"><HardDrive size={15}/>
                  {error ? "Check save status" : saver.saving ? "Saving…" : saver.conflict ? "Draft saved separately" :
                    saver.recovered ? "Recovered in this browser" : pristine ? "Autosaves in this browser" : "Saved in this browser"}
                </div>
              </Menu.Popup>
            </Menu.Positioner></Menu.Portal>
          </Menu.Root>
          {renaming ? <input className="doc-name" aria-label="Document name" autoFocus defaultValue={title} maxLength={96}
            onFocus={e=>e.target.select()} onKeyDown={e=>{
              if(e.nativeEvent.isComposing) return;
              if(e.key==="Escape" || e.key==="Enter") {
                e.preventDefault();
                e.stopPropagation();
              }
              if(e.key==="Escape"){e.currentTarget.value=e.currentTarget.defaultValue; rename(false); resume();}
              if(e.key==="Enter"){e.currentTarget.blur();resume();}
            }} onBlur={e=>{
              rename(false);
              const name=e.currentTarget.value.trim();
              if(name!==e.currentTarget.defaultValue) void editFile(fileId,{name}).then(
                ()=>setFile(current=>current && {...current,name}),()=>setError("Couldn’t save this name."));
            }}/> :
            <button className="doc-name" title="Rename file · Keeps the heading in your writing" aria-label="Rename document" onClick={() => rename(true)}>{title}</button>}
          <button className="brand" aria-label="All documents" title="All documents" onClick={browse}><LayoutGrid size={17}/></button>
          <button className="brand mobile-outline" title="Document outline" aria-label="Outline"
            aria-pressed={outline} onMouseDown={e => e.preventDefault()} onClick={() => setOutline(!outline)}>
            <PanelIcon size={17}/>
          </button>
          <i className="pill-divider"/>
          <button className="brand pin-format" aria-label="Format" title="Format selected text or start typing in a new style"
            aria-pressed={pinned} onMouseDown={e => e.preventDefault()} onClick={() => setPinned(!pinned)}>
            <Baseline size={17} /><span>Format</span>
          </button>
          <Appearance resume={resume} {...appearance} />
        </div>
        {!chat && chatButton}
      </header>
      {focus && <button className="exit-focus" aria-label="Exit focus mode" title="Exit focus mode (Esc)"
        onMouseDown={e => e.preventDefault()} onClick={toggleFocus}><Minimize2 size={16}/></button>}
      {request && <ReplaceDialog action={request.action} conflict={saver.conflict} respond={accepted => {
        setRequest(undefined);
        if (accepted) replaceDoc(request.doc, request.action === "restore");
        else resume();
      }} />}
      {history && <VersionHistory theme={appearance.prefs.theme} id={fileId} doc={doc} conflict={saver.conflict} prepare={recoverSketches}
        close={() => { setHistory(false); resume(); }}
        restore={copy => replaceDoc(withoutEmptyBlocks(copy), true)} />}
      {notice && !history && !request && <div className="replace-notice" role="status">{notice}
        <button onMouseDown={e => e.preventDefault()} onClick={() => instance.current?.chain().focus().undo().run()}>Undo</button>
        <button aria-label="Dismiss" onClick={() => { setNotice(undefined); resume(); }}>×</button>
      </div>}
      {saver.conflict && <div className="conflict" role="status">
        Another tab changed this document. Your edits are saved separately in Version history.
        <button onClick={openLatest}>Open latest</button>
      </div>}
      {error && <div className="save-error">{error}</div>}
      <div ref={reviewSlot} className="review-slot"/>
      <Editor jump={jump} ask={askSelection} key={switchCount} resumeAt={resumeAt} instance={instance} pinned={pinned && !focus && !library} initial={doc}
        onChange={onChange} active={!library} showSample={() => replaceDoc(sampleDoc)}
        outline={outline && !focus} closeOutline={closeOutline} search={search} closeSearch={closeSearch} find={find} focus={focus} />
      </div>}
      {!centered && !library && chat && <Chat key={switchCount} image={image} setImage={setImage} version={saver.version} reviewSlot={reviewSlot} ask={ask} fileId={fileId} title={title} instance={instance} doc={doc}
        close={toggleChat} library={library} focusInput={focusChat.current} notify={setNotice} />}
    </div>
  );
}
