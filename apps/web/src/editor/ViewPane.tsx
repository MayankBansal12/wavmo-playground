import { SlidersHorizontal, Download, X, Copy, ArrowLeft, ChevronLeft, ChevronRight, CodeXml, RotateCcw, Trash2 } from "lucide-react";
import { createPortal } from "react-dom";
import type { JSONContent } from "@tiptap/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { renderDocument } from "./render";
import { aiPrompt, viewPage, typefaces, papers, darkPapers, viewCss, type View } from "./views";

type Props = {
  actions: HTMLElement | null;
  anchor: {index:number;ratio:number};
  onWrite: () => void;
  doc: JSONContent;
  views: View[];
  viewId: string;
  onSelect: (id: string) => void;
  onSave: (view: View) => void;
  onDelete: (id: string) => void;
};

function documentTitle(doc: JSONContent) {
  const heading = doc.content?.find((n) => n.type === "heading");
  const title = (heading?.content ?? []).map((t) => t.text ?? "").join("").trim();
  return title.replace(/[^\w\- ]+/g, "").slice(0, 60) || "document";
}

export function ViewPane({ actions, anchor, onWrite, doc, views, viewId, onSelect, onSave, onDelete }: Props) {
  const view = views.find((v) => v.id === viewId) ?? views[0];
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  const [advanced, setAdvanced] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const css = viewCss(view);
  const base = view.base ?? view.id;
  const tuning = view.tuning ?? {};

  useLayoutEffect(() => {
    const strip = tabs.current!;
    const active = strip.querySelector(".on")!;
    const bar = strip.parentElement!;
    const update = () => {
      back.current!.disabled = strip.scrollLeft < 1;
      next.current!.disabled = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1;
    };
    const reveal = () => {
      // Measure the natural strip first. When it overflows, fit an integral
      // number of tabs between the arrows, with a snap point at every tab.
      const scroll = strip.scrollLeft;
      delete bar.dataset.paged;
      if (strip.scrollWidth > strip.clientWidth) {
        const available = strip.clientWidth - 72;
        const columns = Math.max(2, Math.floor(available / (bar.clientWidth < 520 ? 96 : 126)));
        bar.dataset.paged = "";
        strip.style.setProperty("--count", String(columns));
      }
      // The active tab sticks to the edge during a swipe. Reveal its
      // natural grid position when a new style is chosen or the bar resizes.
      const step = strip.children[0].getBoundingClientRect().width + 4;
      const start = Array.from(strip.children).indexOf(active) * step;
      const end = start + step - 4;
      if (bar.hasAttribute("data-paged")) {
        const aligned = Math.round(scroll / step) * step;
        strip.scrollLeft = Math.max(end - strip.clientWidth, Math.min(aligned, start));
      }
      update();
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(bar);
    strip.addEventListener("scroll", update);
    return () => { observer.disconnect(); strip.removeEventListener("scroll", update); };
  }, [view.id, view.name, views.length]);
  const scrollTabs = (dir:number) => {
    const strip = tabs.current!;
    strip.scrollBy({
      // One step keeps every style reachable around the pinned tab.
      left:dir * (strip.children[0].getBoundingClientRect().width + 4),
      behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "instant" : "smooth",
    });
  };
  const close = (focusTrigger = true) => {
    setEditing(false);
    setAdvanced(false);
    setDeleting(false);
    if (focusTrigger) trigger.current?.focus({preventScroll:true});
  };
  useEffect(() => {
    const dismiss = () => {
      if (deleting) setDeleting(false);
      else if (editing) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing &&
          !document.querySelector(".menu-list,dialog[open]")) dismiss();
    };
    const message = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      if (event.data?.inkwriteEscape) dismiss();
      if (event.data?.inkwriteWrite) {
        frame.current?.blur();
        requestAnimationFrame(onWrite);
      }
    };
    window.addEventListener("message", message);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("message", message);
      window.removeEventListener("keydown", key);
    };
  }, [onWrite, editing, deleting]);

  // Keep interactive widgets and reading position alive through stylesheet changes.
  const docHtml = useMemo(() => renderDocument(doc), [doc]);
  const page = useMemo(() => viewPage(docHtml, css), [docHtml]);
  const sendStyle = (initial = false) => frame.current?.contentWindow?.postMessage({ inkwriteCss: css, anchor: initial ? anchor : undefined }, "*");
  useEffect(() => {
    sendStyle();
  }, [css]);

  const change = (patch: Partial<View>) => {
    if (view.custom) return onSave({ ...view, ...patch });
    const name = "My " + view.name;
    let unique = name;
    for (let i = 2; views.some(v => v.name === unique); i++) unique = name + " " + i;
    const copy: View = { id: "custom-" + Date.now(), base, name: unique, css: view.css, custom: true, ...patch };
    onSave(copy);
    onSelect(copy.id);
  };
  const tune = (patch: View["tuning"]) => change({tuning:{...tuning, ...patch}});
  const size = tuning.size ?? (base === "notebook" ? 20 : base === "terminal" ? 15 : 17);
  const spacing = tuning.spacing ?? (base === "notebook" ? 1.6 : base === "terminal" ? 1.8 : base === "paper" ? 1.78 : 1.76);

  const tintName = Object.entries({...papers, ...darkPapers}).find(([,value]) => value === tuning.tint)?.[0];
  const overrides = [tuning.font, tuning.size && tuning.size + "px", tuning.spacing && "spacing " + tuning.spacing, tintName].filter(Boolean);

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(aiPrompt(css));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([viewPage(docHtml, css)], { type: "text/html" }));
    a.download = `${documentTitle(doc)}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="view-pane">
      <div className="view-bar">
        <button className="view-step" ref={back} title="Previous styles" onClick={() => scrollTabs(-1)}><ChevronLeft size={16}/></button>
        <div className="view-tabs" ref={tabs} role="tablist" aria-label="Document style"
          onKeyDown={event => {
            const active = views.indexOf(view);
            const target = { ArrowLeft:active-1, ArrowRight:active+1, Home:0, End:views.length-1 }[event.key];
            if (target === undefined) return;
            event.preventDefault();
            const index = (target + views.length) % views.length;
            (event.currentTarget.children[index] as HTMLButtonElement).click();
          }}>
          {views.map((v) => (
            <button type="button" role="tab" key={v.id} tabIndex={v.id === view.id ? 0 : -1} data-custom={v.custom} aria-selected={v.id === view.id} className={v.id === view.id ? "on" : ""} aria-label={v.name || "Untitled"} onClick={e => { close(false); onSelect(v.id); e.currentTarget.focus({preventScroll:true}); }}>
              <span aria-hidden className="type-sample" data-style={v.base ?? v.id}>Aa</span>
              <span className="tab-name">{v.name || "Untitled"}</span>
            </button>
          ))}
        </div>
        <button className="view-step" ref={next} title="Next styles" onClick={() => scrollTabs(1)}><ChevronRight size={16}/></button>
      </div>
      {actions && createPortal(<>
        <button type="button" className="brand" ref={trigger} aria-expanded={editing} onClick={() => editing ? close() : setEditing(true)}
          title="Customize this view" aria-label={view.custom ? "Edit style" : "Customize"}>
          <SlidersHorizontal size={17}/><span>{view.custom ? "Edit style" : "Customize"}</span>
        </button>
        <button type="button" className="brand" title="Download HTML" aria-label="Download" onClick={download}>
          <Download size={17}/><span>Download</span>
        </button>
      </>, actions)}
      <div className="view-body">
        <iframe ref={frame} onLoad={() => sendStyle(true)} title="Document view" className="view-frame" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcDoc={page} />
        {editing && (
          <aside className="style-panel" aria-label="Customize view">
            <div className="style-heading">
              {advanced && <button title="Style settings" onClick={() => setAdvanced(false)}><ArrowLeft size={17}/></button>}
              <strong>{advanced ? "Advanced CSS" : "Customize view"}</strong>
              {view.tuning && !advanced && <button title="Reset adjustments" onClick={() => change({tuning:undefined})}><RotateCcw size={15}/></button>}
              <button title="Close style editor" onClick={() => close()}><X size={17}/></button>
            </div>
            <input type="text" className="style-name" value={view.name} onChange={e => change({ name:e.target.value })} aria-label="View name" />
            {advanced ? <>
              <p className="style-help" id="css-scope">
                {overrides.length ? <>Applied after this stylesheet <strong>{overrides.join(" · ")}</strong></> : "Changes appear in the preview as you type."}
              </p>
              <textarea className="style-css" value={view.css} aria-describedby="css-scope" spellCheck={false}
                onChange={e => change({css:e.target.value})} aria-label="View CSS" />
              <button className="style-link" onClick={copyPrompt}><Copy size={15}/>{copied ? "Copied" : "Copy AI prompt"}</button>
            </> : <>
              <div className="view-choices" aria-label="Typeface" role="group">
                {Object.entries(typefaces).map(([name, font]) =>
                  <button key={name} aria-pressed={tuning.font === name || (!tuning.font &&
                    ({clean:"Sans",terminal:"Mono",paper:"Serif",notebook:"Hand"} as Record<string,string>)[base] === name)}
                    onClick={() => tune({font:name as keyof typeof typefaces})}>
                    <span style={{fontFamily:font}}>Aa</span>{name}
                  </button>)}
              </div>
              <label className="style-range">Size
                <input type="range" aria-label="View text size" min="13" max="26" value={size} style={{"--fill":(size-13)/13*100+"%"} as React.CSSProperties} onChange={e => tune({size:e.target.valueAsNumber})} />
                <output>{size}px</output>
              </label>
              <label className="style-range">Spacing
                <input type="range" aria-label="View line spacing" min="1.2" max="2.2" step=".02" value={spacing} style={{"--fill":(spacing-1.2)*100+"%"} as React.CSSProperties} onChange={e => tune({spacing:e.target.valueAsNumber})} />
                <output>{spacing}</output>
              </label>
              <div className="style-range">Paper
                <div className="view-tints">
                  {Object.entries(base === "terminal" ? darkPapers : papers).map(([name, color]) =>
                    <button key={name} title={name} style={{background:color}}
                      aria-pressed={tuning.tint === color} onClick={() => tune({tint:color})} />)}
                </div>
              </div>
              <button className="style-link" onClick={() => setAdvanced(true)}><CodeXml size={16}/>Advanced CSS<ChevronRight size={15}/></button>
            </>}
            <div className="style-footer">
              {deleting ? <>
                Delete this view?
                <button onClick={() => setDeleting(false)}>Cancel</button>
                <button className="danger" onClick={() => { close(); onDelete(view.id); }}>Delete</button>
              </> : view.custom ? <>
                Saved in this browser
                <button title="Delete view" onClick={() => setDeleting(true)}><Trash2 size={15}/></button>
              </> : "Your first change creates a separate view."}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
