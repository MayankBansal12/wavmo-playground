import { renderMath } from "./render";
import { Extension, type Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Check, ArrowDown, ArrowUp, CaseSensitive, ChevronRight, CornerDownLeft, WholeWord, Undo2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const key = new PluginKey<DecorationSet>("find");
export const FindHighlights = Extension.create({
  name: "findHighlights",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, previous) => tr.getMeta(key) ?? previous.map(tr.mapping, tr.doc),
      },
      props: { decorations: state => key.getState(state) },
    })];
  },
});

type Hit = { from: number; to: number; block?: "Drawing"|"Formula"; label?:string };
function highlight(hit:Hit,current:boolean) {
  const attrs={class:"find-hit"+(current?" current":"")+(hit.block?" found-block":"")};
  return hit.block ? Decoration.node(hit.from,hit.to,attrs,{label:hit.label}) : Decoration.inline(hit.from,hit.to,attrs);
}
function matches(doc: Node, query: string, exact: boolean, whole: boolean) {
  const hits: Hit[] = [];
  if (!query) return hits;
  const letters = "[\\p{L}\\p{M}\\p{N}_]";
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(whole ? "(?<!" + letters + ")" + literal + "(?!" + letters + ")" : literal, exact ? "gu" : "giu");
  const atomic = (node:Node,pos:number) => {
    const elements=node.attrs.scene?.elements;
    const text=node.attrs.latex || (Array.isArray(elements) ? elements.map(el=>el?.text).filter(Boolean).join(" ") : "");
    const match=typeof text==="string" && text.match(pattern);
    if (match) hits.push({from:pos,to:pos+node.nodeSize,block:node.attrs.latex?"Formula":"Drawing",
      label:node.type.name==="drawing" ? match[0] : undefined});
  };
  doc.descendants((node, pos) => {
    if (node.isLeaf) { atomic(node,pos); return false; }
    if (!node.isTextblock) return;
    // Adjacent runs may have different marks. An inline atom is a boundary
    // that must never be swallowed by a text replacement.
    let text = "", start = pos + 1;
    function collect() {
      for (const match of text.matchAll(pattern)) {
        const from = start + match.index!;
        hits.push({from, to: from + match[0].length});
      }
      text = "";
    }
    node.forEach((child, offset) => {
      if (child.isText) text += child.text;
      else { collect(); atomic(child,pos+1+offset); start = pos + 1 + offset + child.nodeSize; }
    });
    collect();
    return false;
  });
  return hits;
}

// KaTeX can split one name across several glyph spans. Locate the visible
// characters without rewriting the rendered formula or its LaTeX source.
function revealFormula(mark:Element | null | undefined, query:string) {
  const box=mark?.querySelector<HTMLElement>(".math-block .math-render");
  if (!box || !box.clientWidth || box.scrollWidth <= box.clientWidth) return;
  const math=box.querySelector(".katex-html") ?? box;
  let term=query.replace(/^\\/,"").toLowerCase();
  const text=math.textContent?.toLowerCase() ?? "";
  let offset=text.indexOf(term);
  if(offset<0 && /^[a-z]+$/i.test(term)) {
    // Match a LaTeX command such as "lambda" to its rendered symbol.
    const preview=document.createElement("span");
    preview.innerHTML=renderMath("\\"+query.replace(/^\\/,""),false,"html");
    term=preview.querySelector(".katex-html")?.textContent?.toLowerCase() ?? "";
    offset=text.indexOf(term);
  }
  if(offset<0 || !term) return;
  const walker=document.createTreeWalker(math,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode(); node; node=walker.nextNode()) {
    const length=node.textContent?.length ?? 0;
    if(offset>=length) { offset-=length; continue; }
    const range=document.createRange();
    range.setStart(node,offset);
    range.setEnd(node,Math.min(length,offset+term.length));
    const left=range.getBoundingClientRect().left-box.getBoundingClientRect().left;
    box.scrollLeft+=left-box.clientWidth*.4;
    break;
  }
}

// A library result should place the writer at the passage without
// selecting text that could be overwritten on the next keystroke.
const recentQuery = new WeakMap<Editor,string>();
export function revealMatch(editor:Editor,query:string) {
  const {doc,tr}=editor.state;
  const hit=matches(doc,query,false,false)[0];
  if(!hit) {editor.view.focus();return;}
  recentQuery.set(editor,query);
  tr.setSelection(TextSelection.near(doc.resolve(hit.to)));
  editor.view.dispatch(tr.setMeta(key,DecorationSet.create(doc,[highlight(hit,true)])));
  editor.view.focus();
  const pane=editor.view.dom.closest(".write-pane");
  const mark=pane?.querySelector(".find-hit.current");
  const center=()=>{
    mark?.scrollIntoView({block:"center",inline:"nearest"});
    if(hit.block==="Formula") revealFormula(mark,query);
  };
  center();
  const observer=new ResizeObserver(center);
  observer.observe(editor.view.dom);
  const clear=()=>{
    clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener("wheel",clear,true);
    document.removeEventListener("touchstart",clear,true);
    editor.off("destroy",clear);
    editor.off("update",clear);
    document.removeEventListener("pointerdown",clear,true);
    document.removeEventListener("keydown",clear,true);
    if(!editor.isDestroyed && key.getState(editor.state)===decoration) {
      editor.view.dispatch(editor.state.tr.setMeta(key,DecorationSet.empty));
    }
  };
  const decoration=key.getState(editor.state);
  const timer=setTimeout(clear,3500);
  document.addEventListener("wheel",clear,{capture:true,passive:true});
  document.addEventListener("touchstart",clear,{capture:true,passive:true});
  editor.on("destroy",clear);
  editor.on("update",clear);
  document.addEventListener("pointerdown",clear,true);
  document.addEventListener("keydown",clear,true);
}

// Preserve sentence starts and acronyms in prose. Explicit spelling,
// case-sensitive queries and code are always literal.
function adaptCase(text:string, replacement:string) {
  if(!replacement || replacement!==replacement.toLocaleLowerCase()) return replacement;
  if(text.length>1 && text===text.toLocaleUpperCase() && text!==text.toLocaleLowerCase()) return replacement.toLocaleUpperCase();
  if(/^\p{Lu}/u.test(text) && text.slice(1)===text.slice(1).toLocaleLowerCase()) {
    return replacement.replace(/^\p{Ll}/u,letter=>letter.toLocaleUpperCase());
  }
  return replacement;
}

export function Find({ editor, close }: {editor: Editor; close: () => void}) {
  const input = useRef<HTMLInputElement>(null);
  const pane = editor.view.dom.closest<HTMLElement>(".write-pane")!;
  const tools = useRef<HTMLElement>(null);
  const originalScroll = useRef(pane.scrollTop);
  const moved = useRef(false);
  const [doc, setDoc] = useState(editor.state.doc);
  const [query, setQuery] = useState(() => {
    const { $from, $to } = editor.state.selection;
    return ($from.sameParent($to) && doc.textBetween($from.pos,$to.pos)) || recentQuery.get(editor) || "";
  });
  const [replacement, setReplacement] = useState("");
  const [expanded, expand] = useState(false);
  const [exact, matchCase] = useState(false);
  const [wordPreference, matchWord] = useState<boolean>();
  const [keepCase, preserve] = useState(true);
  const [position, setPosition] = useState(recentQuery.has(editor) ? 0 : editor.state.selection.from);
  const [message, setMessage] = useState("");
  const allHits = useMemo(() => matches(doc, query, exact, false), [doc, query, exact]);
  const words = useMemo(() => expanded || wordPreference ? matches(doc,query,exact,true) : allHits,
    [expanded,wordPreference,allHits,doc,query,exact]);
  const partials=allHits.length-words.length;
  // A term surrounded by other words is the safe default when changing
  // prose. Keep substring-only searches usable and report their scope.
  const whole=wordPreference ?? (expanded && partials>0 && words.some(hit=>!hit.block) && /^\p{L}+$/u.test(query));
  const hits=whole ? words : allHits;
  const adjusted = useMemo(()=>{
    const changes=new Map<number,string>();
    if(!expanded || !replacement || exact || replacement!==replacement.toLocaleLowerCase()) return changes;
    for(const hit of hits) {
      if(hit.block) continue;
      const pos=doc.resolve(hit.from);
      if(pos.parent.type.spec.code || pos.nodeAfter?.marks.some(mark=>mark.type.spec.code)) continue;
      const value=adaptCase(doc.textBetween(hit.from,hit.to),replacement);
      if(value!==replacement) changes.set(hit.from,value);
    }
    return changes;
  },[doc,hits,replacement,expanded,exact]);
  const literalCase = expanded && !exact && replacement!==replacement.toLocaleLowerCase()
    && hits.filter(hit=>!hit.block).length>1;
  const index = Math.max(0, hits.findIndex(hit => hit.from >= position));
  const current = hits[index];

  useLayoutEffect(() => {
    recentQuery.delete(editor);
    input.current?.select();
    const update = () => { setMessage(""); setDoc(editor.state.doc); };
    editor.on("update", update);
    return () => {
      editor.off("update", update);
      if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(key, DecorationSet.empty));
    };
  }, [editor]);

  // Keep the search tray above a software keyboard without resizing the page.
  useLayoutEffect(() => {
    const tray = tools.current!;
    const viewport = window.visualViewport;
    const align = () => {
      const bounds = pane.getBoundingClientRect();
      const top = Math.max(bounds.top, viewport?.offsetTop ?? 0);
      const bottom = Math.min(bounds.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight));
      tray.style.left = bounds.left + bounds.width / 2 + "px";
      tray.style.bottom = innerHeight - bottom + "px";
      tray.style.maxWidth = bounds.width - 16 + "px";
      pane.style.setProperty("--tools-height", tray.offsetHeight + "px");
      pane.style.setProperty("--tools-end", tray.style.bottom);
      pane.style.setProperty("--tools-left", bounds.left + "px");
      pane.style.setProperty("--tools-width", bounds.width + "px");
      if (!current || moved.current || editor.state.doc !== doc) return;
      const line = editor.view.coordsAtPos(current.from);
      const safeEnd = bottom - tray.offsetHeight - 16;
      if (line.top < top + 12 || line.bottom > safeEnd - 12) pane.scrollTop += line.top - top - Math.max(12, (safeEnd-top)*.35);
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(tray);
    observer.observe(pane);
    viewport?.addEventListener("resize", align);
    viewport?.addEventListener("scroll", align);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("resize", align);
      viewport?.removeEventListener("scroll", align);
    };
  }, [pane, doc, current, editor]);

  useLayoutEffect(() => {
    if (editor.state.doc !== doc) return;
    // Keep navigation and Replace all exhaustive without creating thousands
    // of spans for the first letter of a search in a long manuscript.
    const start = hits.length <= 300 ? 0 : Math.max(0, index - 140);
    const marks = hits.slice(start, start + 300).map((hit, i) => highlight(hit,i+start===index));
    editor.view.dispatch(editor.state.tr.setMeta(key, DecorationSet.create(doc, marks)));
    if (!current || moved.current) return;
    const mark = pane.querySelector(".find-hit.current");
    if(current.block==="Formula") revealFormula(mark,query);
    const pre = mark?.closest("pre");
    if (pre && mark) pre.scrollLeft += mark.getBoundingClientRect().left - pre.getBoundingClientRect().left - 32;
  }, [hits, index, expanded, editor, pane]);

  const step = (delta: number) => {
    moved.current = false;
    if (hits.length) setPosition(hits[(index + delta + hits.length) % hits.length].from);
  };
  const finish = (select: boolean) => {
    const scroll = select || moved.current ? pane.scrollTop : originalScroll.current;
    if (select && current && editor.state.doc === doc) {
      if(current.block) editor.commands.setNodeSelection(current.from);
      else editor.commands.setTextSelection(current);
    }
    close();
    editor.view.focus();
    pane.scrollTop = scroll;
  };
  useEffect(() => {
    const click = (e: PointerEvent) => {
      const el = e.target as Element;
      if (el.closest(".topbar, .outline")) close();
      if (el.closest(".write-pane")) moved.current = true;
    };
    document.addEventListener("pointerdown", click, true);
    return () => document.removeEventListener("pointerdown", click, true);
  }, [close]);

  function replace(all: boolean) {
    if (!current || editor.state.doc !== doc) return;
    moved.current = false;
    // Labels and formula sources are searchable, but only their dedicated
    // editors may change them. Text replacement never deletes an atom.
    const changes = (all ? hits : [current]).filter(hit=>!hit.block);
    if(!changes.length) return;
    // Don't silently widen the scope when the last standalone word disappears.
    if (whole && wordPreference === undefined) matchWord(true);
    const tr = closeHistory(editor.state.tr);
    for (let i = changes.length - 1; i >= 0; i--) {
      const {from, to} = changes[i];
      const marks = doc.resolve(from).nodeAfter?.marks;
      const value=keepCase ? adjusted.get(from) ?? replacement : replacement;
      if (value) tr.replaceWith(from, to, editor.schema.text(value, marks));
      else tr.delete(from, to);
    }
    editor.view.dispatch(tr);
    editor.view.dispatch(closeHistory(editor.state.tr));
    const skipped=all ? hits.filter(hit=>hit.block) : [];
    const kinds=["Formula","Drawing"].filter(type=>skipped.some(hit=>hit.block===type));
    const detail=kinds.map(kind=>{
      const count=skipped.filter(hit=>hit.block===kind).length;
      return count+" "+kind.toLowerCase()+(count>1?"s":"");
    }).join(" and ");
    setMessage("Replaced "+changes.length+(detail?" · "+detail+" unchanged":""));
    setPosition(tr.mapping.map(current.to));
    if (document.activeElement instanceof HTMLButtonElement) input.current?.select();
  }

  return <section ref={tools} aria-label="Find and replace" className="find" onKeyDown={e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && (message || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (e.shiftKey) editor.commands.redo();
      else editor.commands.undo();
      setMessage("");
      return;
    }
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); finish(false); }
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) finish(true);
      else if (e.target !== input.current) replace(false);
      else step(e.shiftKey ? -1 : 1);
    }
  }}>
    <div className="find-row">
      <button title="Show replacement" aria-expanded={expanded} onClick={() => expand(!expanded)}><ChevronRight size={16}/></button>
      <label className="find-field">
        <input aria-label="Find text" placeholder="Find in document" ref={input} value={query}
          onChange={e => { moved.current = false; setQuery(e.target.value); setPosition(editor.state.selection.from); setMessage(""); }} />
        <span role="status">{query && (current ? (current.block ? current.block+" · " : "")+(index+1) + " / " + hits.length : "No matches")}</span>
      </label>
      <button title="Previous match" disabled={!current} onClick={() => step(-1)}><ArrowUp size={16}/></button>
      <button title="Next match" disabled={!current} onClick={() => step(1)}><ArrowDown size={16}/></button>
      <div className="find-options">
      <button title="Match case" aria-pressed={exact} onClick={() => {matchCase(!exact);setMessage("");}}><CaseSensitive size={19}/></button>
      <button title="Whole words" aria-pressed={whole} onClick={() => {matchWord(!whole);setMessage("");}}><WholeWord size={16}/></button>
      <button title="Select match (Ctrl+Enter)" disabled={!current} onClick={() => finish(true)}><CornerDownLeft size={16}/></button>
      </div>
      <button title="Close search" onClick={() => finish(false)}><X size={17}/></button>
    </div>
    {expanded && <div className="find-row replace-row">
      <label className="find-field">
        <input aria-label="Replace with" placeholder="Replace with" value={replacement}
          onChange={e => { setReplacement(e.target.value); setMessage(""); }} />
      </label>
      <button disabled={!current || !!current.block} onClick={() => replace(false)}>Replace</button>
      <button disabled={!hits.some(hit=>!hit.block)} onClick={() => replace(true)}>Replace all</button>
    </div>}
    {expanded && !message && (partials>0 || adjusted.size>0 || literalCase) && <div className="replace-feedback">
      {partials>0 && <button onClick={()=>matchWord(!whole)}>
        {partials} partial {partials===1?"match":"matches"} {whole?"excluded":"included"}
        <span>{whole?"Include":"Exclude"}</span>
      </button>}
      {literalCase && <span className="literal-case" title={replacement}>Every match → <strong>{replacement}</strong></span>}
      {adjusted.size>0 && <button aria-pressed={keepCase} onClick={()=>preserve(!keepCase)}>
        {keepCase && <Check size={13}/>}Keep case
      </button>}
    </div>}
    {expanded && message && <div className="replace-feedback">
      <span role="status">{message}</span>
      <button title="Undo replacement" onClick={() => { editor.commands.undo(); input.current?.focus(); }}><Undo2 size={15}/>Undo</button>
    </div>}
  </section>;
}
