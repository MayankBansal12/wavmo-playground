import { Menu } from "@base-ui/react/menu";
import type { JSONContent } from "@tiptap/react";
import { Archive, ArchiveRestore, ArrowLeft, ArrowUpRight, Check, ChevronDown, Copy, Ellipsis, FileText, Folder, FolderInput, Scan, LayoutGrid, List, PanelLeft, Pencil, Plus, Search, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { blockText, editFile, files, readDocument, summarize, type FileInfo, type FilePatch } from "./store";
import { renderMath, svgDataUrl } from "./render";
import { MathText } from "./MathText";
import { blankDoc } from "./sample";
import { scenes } from "./examples";

export function Rail({create,outline,toggleOutline,find,focus}: {
  create:()=>void; outline:boolean; toggleOutline:()=>void; find:()=>void; focus:()=>void;
}) {
  return <nav className="desk-rail" aria-label="Workspace" onMouseDown={e=>e.preventDefault()}>
    <button aria-label="Create document" data-tip="New document" onClick={create}><Plus/></button>
    <i/>
    <button aria-label="Outline" data-tip="Outline" aria-pressed={outline} onClick={toggleOutline}><PanelLeft/></button>
    <button aria-label="Search document" data-tip="Find and replace" onClick={find}><Search/></button>
    <button aria-label="Focus mode" data-tip="Focus mode" onClick={focus}><Scan/></button>
  </nav>;
}

export function NameDialog({title,value,close,save,folders}: {
  title:string; value:string; close:()=>void; save:(text:string)=>Promise<void>; folders?:string[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, set] = useState(value);
  const [error,fail] = useState("");
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector("input")?.select();
    return () => el.close();
  },[]);
  const busy = useRef(false);
  const submit = async (next:string) => {
    if (busy.current) return;
    busy.current = true;
    try { if (next.trim()!==value) await save(next.trim()); close(); }
    catch { busy.current=false; fail("Couldn’t save. Try again."); }
  };
  return <dialog className="replace-dialog name-dialog" ref={ref} aria-label={title}
    onCancel={close} onClick={e=>{if(e.target===e.currentTarget) void submit(text);}}>
    <form onSubmit={e=>{e.preventDefault(); void submit(text);}}>
      <h2>{title}</h2>
      <input aria-label={folders ? "Folder name" : "Document name"} value={text} maxLength={96}
        placeholder={folders ? "New folder name" : "Use the first line"} onChange={e=>set(e.target.value)}/>
      {folders && <div className="folder-options">{["",...folders].map(folder=>
        <button type="button" key={folder} aria-pressed={text===folder} onClick={()=>void submit(folder)}><Folder size={14}/>{folder || "No folder"}</button>)}</div>}
      {error && <p role="alert">{error}</p>}
      <small>Enter to apply · Esc to cancel</small>
    </form>
  </dialog>;
}

const examples = ["Journal","Research","Engineering"];
type Filter = "All"|"Starred"|"Archive";
type Props = {
  theme?:string; current?:string; activeDoc:JSONContent; currentName:string;
  navigate:(id?:string,initial?:JSONContent,folder?:string,name?:string)=>Promise<void>;
  openMatch:(id:string,query:string)=>void; back:()=>void; changed:(info:FileInfo)=>void; error:string|null;
};

// Load vectors only for visible cards, keeping heavy drawings out of the
// file index. The card displays the same inert SVG as the document.
function DiagramPreview({id,doc}:{id:string;doc?:JSONContent}) {
  const frame=useRef<HTMLSpanElement>(null);
  const [url,setUrl]=useState("");
  useEffect(()=>{
    let alive=true;
    const show=(content?:JSONContent)=>{
      const svg=content?.content?.find(block=>block.type==="drawing")?.attrs?.svg;
      if(alive && svg) setUrl(svgDataUrl(svg));
    };
    const observe=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting) return;
      observe.disconnect();
      if(doc) show(doc);
      else void readDocument(id).then(value=>show(value.doc)).catch(()=>{ /* Keep the text fallback. */ });
    });
    observe.observe(frame.current!);
    return ()=>{alive=false;observe.disconnect();};
  },[id,doc]);
  return <span ref={frame} className="diagram-preview">{url ? <img src={url} alt="Drawing"/> : "Drawing"}</span>;
}

type Formula = {from:number; to:number; source:string};
function searchable(doc:JSONContent) {
  let text="";
  const formulae:Formula[]=[];
  const append=(part:string)=>{
    const normalized=part.replace(/\s+/g," ");
    text+=text.endsWith(" ") ? normalized.trimStart() : normalized;
  };
  const visit=(block:JSONContent)=>{
    if (block.attrs?.latex) {
      const from=text.length;
      append(block.attrs.latex);
      formulae.push({from,to:text.length,source:block.attrs.latex});
    } else if (block.type==="drawing") {
      const elements=block.attrs?.scene?.elements;
      if(Array.isArray(elements)) append(elements.map(el=>el?.text).filter(Boolean).join(" "));
    } else if(block.content) {
      block.content.forEach(child=>{
        visit(child);
        if(!["heading","paragraph","codeBlock"].includes(block.type ?? "")) append(" ");
      });
    } else append(blockText(block));
  };
  visit(doc);
  return {text,formulae};
}

// Search the source, then render intact equations at their original offsets.
// A source match highlights the formula as a unit, as it does on the page.
function matchExcerpt(text:string,query:string,formulae:Formula[]=[]) {
  const start=text.toLocaleLowerCase().indexOf(query);
  if(start<0) return null;
  const end=start+query.length;
  let pos=Math.max(0,start-40);
  const limit=Math.min(text.length,end+72);
  const pieces:React.ReactNode[]=[];
  function prose(until:number) {
    if(until<=pos) return;
    if(start>=until || end<=pos) pieces.push(text.slice(pos,until));
    else {
      if(pos<start) pieces.push(text.slice(pos,start));
      pieces.push(<mark key={pos}>{text.slice(Math.max(start,pos),Math.min(end,until))}</mark>);
      if(end<until) pieces.push(text.slice(end,until));
    }
    pos=until;
  }
  for(const math of formulae) {
    if(math.to<=pos) continue;
    if(math.from>=limit) break;
    prose(math.from);
    const Tag=math.to>start && math.from<end ? "mark" : "span";
    pieces.push(<Tag key={math.from} className="match-math" aria-label={math.source}
      dangerouslySetInnerHTML={{__html:renderMath(math.source,false,"html")}}/>);
    pos=math.to;
  }
  prose(limit);
  return <span className="match-line">{start>40?"…":""}{pieces}{pos<text.length?"…":""}</span>;
}

export function Library({theme,current,activeDoc,currentName,navigate,openMatch,back,changed,error}:Props) {
  const [items,setItems] = useState<FileInfo[]>([]);
  const [filter,show] = useState<Filter>("All");
  const [folder,setFolder] = useState("");
  const [query,search] = useState("");
  const [list,layout] = useState(false);
  const [notice,fail] = useState("");
  const [editing,edit] = useState<{file:FileInfo; move:boolean}>();
  const searchBox = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const term=query.trim().toLocaleLowerCase().replace(/\s+/g," ");
  const searching=!!term;
  const [bodies,indexBodies]=useState(new Map<string,ReturnType<typeof searchable>>());
  const [busy,setBusy]=useState(false);
  // Read saved text only while searching. Keep it in this library instance,
  // without enlarging the persistent index or ever executing an embed.
  useEffect(()=>{
    if (!searching) return;
    let cancelled=false;
    setBusy(true);
    const collect=async()=>{
      const text=new Map<string,ReturnType<typeof searchable>>();
      for(const file of items) {
        if(cancelled) return;
        const doc=file.id===current ? activeDoc : (await readDocument(file.id)).doc;
        if(doc) text.set(file.id,searchable(doc));
      }
      if(!cancelled) indexBodies(text);
    };
    void collect().catch(()=>{if(!cancelled) fail("Some documents couldn’t be searched.");})
      .finally(()=>{if(!cancelled) setBusy(false);});
    return ()=>{cancelled=true;};
  },[items,searching,activeDoc,current]);
  const refresh = () => files().then(setItems,()=>fail("Couldn’t read your documents."));
  useEffect(()=>{
    void refresh();
    window.addEventListener("focus", refresh);
    return ()=>window.removeEventListener("focus",refresh);
  },[]);
  useEffect(()=>{
    const key = (e:KeyboardEvent) => {
      if (editing || e.isComposing || e.defaultPrevented || document.querySelector(".menu-list") ||
          (e.target as Element).closest?.(".desk-chat")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchBox.current?.focus();
        searchBox.current?.select();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (query) search("");
        else if (folder) setFolder("");
        else back();
      }
    };
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  },[back,editing,folder,query]);
  const update = async (file:FileInfo,patch:FilePatch) => {
    await editFile(file.id,patch);
    const info = {...file,...patch};
    changed(info);
    setItems(all => all.map(f => f.id===file.id ? info : f));
    if (folder && patch.folder !== folder && ("folder" in patch || patch.archived) &&
        !items.some(f=>f.folder===folder && f.id!==file.id && !f.archived)) setFolder("");
  };
  const apply = (file:FileInfo,patch:FilePatch) => void update(file,patch).catch(()=>fail("Couldn’t update this document."));
  const duplicate = async (file:FileInfo) => {
    try {
      const doc = file.id===current ? activeDoc : (await readDocument(file.id)).doc;
      await navigate(undefined,doc ?? blankDoc,file.folder,(file.name || file.title)+" · Copy");
    } catch { fail("Couldn’t make a copy."); }
  };
  const all = items.map(f=> f.id===current ? {...f,...summarize(activeDoc),modified:f.modified} : f);
  const folders = [...new Set(all.filter(f=>!f.archived).map(f=>f.folder).filter((f):f is string=>!!f))].sort();
  const visible = all.filter(f=>{
    if (filter==="Archive" ? !f.archived : f.archived) return false;
    if (filter==="Starred" && !f.starred) return false;
    if (folder && f.folder!==folder) return false;
    return !term || [f.name,f.title,bodies.get(f.id)?.text ?? f.excerpt,f.folder]
      .some(value=>value?.toLocaleLowerCase().replace(/\s+/g," ").includes(term));
  }).sort((a,b)=> b.modified-a.modified);
  const newDoc = () => void navigate(undefined,undefined,folder||undefined);
  return <div className="library">
    <header className="shelf-bar">
      <button title="Back to writing" aria-label="Back to document" onClick={back}><ArrowLeft size={16}/><span className="inkwrite-mark"/><span>{currentName}</span></button>
      <label><Search size={16}/><input type="search" aria-label="Search documents" placeholder="Search" value={query}
        ref={searchBox} onChange={e=>search(e.target.value)}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing || !visible.length) return;
          if(e.key==="Enter" && searching) {
            e.preventDefault();
            openMatch(visible[0].id,query.trim());
          } else if (e.key==="ArrowDown") {
            e.preventDefault();
            results.current?.querySelector<HTMLButtonElement>(".open-card")?.focus();
          }
        }}/></label>
      <button className="shelf-new" onClick={newDoc} aria-label="New document"><Plus size={16}/>New<span> document</span></button>
    </header>
    <main className="shelf">
      <div className="shelf-inner">
        <div className="shelf-title">
          <h1>{folder || (filter==="All" ? "Documents" : filter)}<sup>{visible.length}</sup></h1>
        </div>
        <div className="shelf-options">
          {(["All","Starred","Archive"] as const).map((name,i)=>{
            const Icon = [FileText,Star,Archive][i];
            return <button key={name} aria-pressed={filter===name && !folder}
              onClick={()=>{show(name);setFolder("");}}><Icon size={14}/>{name}</button>;
          })}
          <Menu.Root modal={false}>
            <Menu.Trigger className="folder-toggle" aria-label="Folders" title="Folders" aria-pressed={!!folder}><Folder size={15}/><span>Folders</span><ChevronDown size={13}/></Menu.Trigger>
            <Menu.Portal><Menu.Positioner sideOffset={6} className="file-position">
              <Menu.Popup className="menu-list" data-theme={theme}>
                <Menu.Item onClick={()=>edit({file:all.find(f=>f.id===current)!,move:true})} disabled={!current || !items.length}><FolderInput size={15}/>Move current document</Menu.Item>
                {folders.length>0 && <Menu.Separator className="menu-divider"/>}
                {folders.map(name=><Menu.Item key={name} onClick={()=>{show("All");setFolder(name);search("");}}><Folder size={15}/>{name}{name===folder && <Check size={14}/>}</Menu.Item>)}
              </Menu.Popup>
            </Menu.Positioner></Menu.Portal>
          </Menu.Root>
          {!searching && <button className="switch-layout" title={list?"Grid view":"List view"} onClick={()=>layout(!list)}>{list?<LayoutGrid size={17}/>:<List size={18}/>}</button>}
        </div>
        {(error || notice) && <p role="alert">{error || notice}</p>}
        {filter==="All" && !folder && !query && folders.length>0 && <div className="folder-row">
          {folders.map(name=><button onClick={()=>setFolder(name)} key={name}><Folder size={17}/>{name}<small>{all.filter(f=>f.folder===name && !f.archived).length}</small></button>)}
        </div>}
        <div ref={results} className={list || searching ? "documents rows" : "documents"}
          onKeyDown={e=>{
            if(!searching || !["ArrowUp","ArrowDown"].includes(e.key)) return;
            const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(".open-card"));
            const i=buttons.indexOf(e.target as HTMLButtonElement);
            if(i<0) return;
            e.preventDefault();
            if(e.key==="ArrowUp" && !i) searchBox.current?.focus();
            else buttons[i+(e.key==="ArrowDown" ? 1 : -1)]?.focus();
          }}>
          {visible.map(file=>{
            const name = file.name || file.title;
            const {math,heading}=file.preview ?? {};
            const count=heading?.split("\uFFFC").length;
            const headingText=heading?.includes("\uFFFC") ? <MathText text={heading} math={math}/> : file.title;
            const date = new Date(file.modified);
            return <article key={file.id} className="file-card" data-active={file.id===current} data-kind={file.kind}>
              <button className="open-card" aria-label={"Open "+name} onClick={()=>openMatch(file.id,query.trim())}>
                <div className="paper-preview">
                  <div><b>{headingText}</b>
                    {!searching && !list && file.kind==="drawing" && (file.title==="Drawing" || file.excerpt.includes("[Drawing]")) ?
                      <DiagramPreview id={file.id} doc={file.id===current ? activeDoc : undefined}/> :
                      file.excerpt ? <p><MathText text={file.excerpt} math={math} offset={count ? count-1 : 0}/></p> : <span className="paper-lines"/>}
                  </div>
                </div>
                <div className="file-caption">
                  <strong>{file.starred && <Star size={13} fill="currentColor"/>}{name}</strong>
                  {searching && (matchExcerpt(bodies.get(file.id)?.text ?? file.excerpt,term,bodies.get(file.id)?.formulae) ??
                    matchExcerpt(file.name || file.title,term) ?? matchExcerpt(file.title,term) ?? matchExcerpt(file.folder ?? "",term))}
                  <small>{file.id===current && <em>Open</em>}{file.folder && file.folder+" · "}<time title={date.toLocaleString()}>{date.toLocaleDateString(undefined,{month:"short",day:"numeric"})}</time></small>
                </div>
              </button>
              <Menu.Root modal={false}>
                <Menu.Trigger className="file-more" aria-label={"Options for "+name}><Ellipsis size={18}/></Menu.Trigger>
                <Menu.Portal><Menu.Positioner className="file-position" align="end" sideOffset={5}>
                  <Menu.Popup className="menu-list" data-theme={theme}>
                    <Menu.Item onClick={()=>edit({file,move:false})}><Pencil size={16}/>Rename</Menu.Item>
                    <Menu.Item onClick={()=>apply(file,{starred:!file.starred})}><Star size={16}/>{file.starred?"Unstar":"Star"}</Menu.Item>
                    <Menu.Item onClick={()=>edit({file,move:true})}><FolderInput size={16}/>Move to folder</Menu.Item>
                    <Menu.Item onClick={()=>duplicate(file)}><Copy size={16}/>Duplicate</Menu.Item>
                    <Menu.Separator className="menu-divider"/>
                    <Menu.Item onClick={()=>apply(file,{archived:!file.archived})}>{file.archived?<ArchiveRestore size={16}/>:<Archive size={16}/>}{file.archived?"Restore":"Archive"}</Menu.Item>
                  </Menu.Popup>
                </Menu.Positioner></Menu.Portal>
              </Menu.Root>
            </article>;
          })}
        </div>
        {!visible.length && <div className="shelf-empty">
          {query ? busy ? "Searching…" : "No matching documents" : filter==="Starred" ? "Star a document from its ··· menu to keep it here." : filter==="Archive" ? "Your archive is empty." : "No documents here yet."}
          {query && <button onClick={()=>search("")}><X size={14}/>Clear search</button>}
        </div>}
        {!query && !folder && filter==="All" && <section className="examples">
          <h2>Start from an example</h2>
          <div>{examples.map(type=><button key={type} onClick={()=>navigate(undefined,scenes[type])}>
            <span aria-hidden className={"mini-book "+type}><i>{type==="Journal"?"Aa":type==="Research"?"∑":"{ }"}</i></span>
            {type}<ArrowUpRight size={14}/>
          </button>)}</div>
        </section>}
      </div>
    </main>
    {editing && <NameDialog title={editing.move?"Move to folder":"Rename document"} folders={editing.move?folders:undefined}
      value={editing.move ? editing.file.folder||"" : editing.file.name || editing.file.title}
      close={()=>edit(undefined)} save={value=>update(editing.file,editing.move?{folder:value}:{name:value})}/>}
  </div>;
}
