import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { Check, RotateCcw, SlidersHorizontal } from "lucide-react";
import { fonts } from "./typography";

const defaults = { font: "Sans", custom: "", size: 18, spacing: "Normal", width: "Normal", theme: "Light" };
type Preferences = typeof defaults;
const storageKey = "wavmo.appearance";
const spacing: Record<string, number> = { Tight: 1.4, Normal: 1.7, Loose: 2 };
const widths: Record<string, number> = { Narrow: 580, Normal: 720, Wide: 960 };

export function useAppearance(persist = true) {
  const [prefs, update] = useState<Preferences>(() => {
    if (!persist) return defaults;
    try { return { ...defaults, ...JSON.parse(localStorage.getItem(storageKey) ?? "{}") }; }
    catch { return defaults; }
  });
  useEffect(() => {
    if (!persist) return;
    try { localStorage.setItem(storageKey, JSON.stringify(prefs)); }
    catch { /* Preferences can still be used in a storage-restricted browser. */ }
  }, [prefs, persist]);
  const font = prefs.font === "Custom" && prefs.custom.trim()
    ? '"' + CSS.escape(prefs.custom.trim()) + '", ' + fonts.Sans
    : fonts[prefs.font as keyof typeof fonts] ?? fonts.Sans;
  const style = {
    "--writing-font": font, "--writing-size": prefs.size + "px",
    "--writing-spacing": spacing[prefs.spacing], "--writing-width": widths[prefs.width] + "px",
  } as React.CSSProperties;
  return { prefs, update, style, persist };
}

export function Appearance({ prefs, update, resume, persist }: ReturnType<typeof useAppearance> & { resume: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); setOpen(false); resume(); }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  // Keep the active line above the phone sheet during a live preview.
  useLayoutEffect(()=>{
    if(!open) return;
    const panel=root.current?.querySelector(".appearance-panel");
    const pane=root.current?.closest(".desk-main")?.querySelector(".write-pane");
    const selection=window.getSelection();
    if(!pane || !panel || panel.getBoundingClientRect().top<85 || !selection?.rangeCount || !pane.contains(selection.anchorNode)) return;
    const line=selection.getRangeAt(0).getBoundingClientRect();
    const bottom=panel.getBoundingClientRect().top-16;
    const top=pane.getBoundingClientRect().top+12;
    if(line.bottom>bottom && line.top<innerHeight) pane.scrollTop+=Math.min(line.bottom-bottom,line.top-top);
  },[open,prefs]);
  const group = (key: "width" | "spacing" | "theme", label: string, options: string[]) => (
    <div className="page-group" role="group" aria-label={label}>
      <span>{label}</span>
      <div className={'appearance-options ' + key}>
        {options.map(value => <button key={value} aria-pressed={prefs[key] === value} onClick={() => update({ ...prefs, [key]: value })}>
          {key === "theme" && <i data-paper={value}>{prefs.theme === value && <Check size={12} />}</i>}{key==="spacing" && <span className="lines" style={{gap:spacing[value]===2?4:spacing[value]===1.4?1:2.5}}><i/><i/><i/></span>}{value}
        </button>)}
      </div>
    </div>
  );
  return (
    <div className="appearance" ref={root}>
      <button className="brand appearance-toggle" aria-label="Page" title="Writing appearance" aria-expanded={open} onClick={() => { setOpen(!open); if (open) resume(); }}><SlidersHorizontal size={16} /><span>Page</span></button>
      {open && <section aria-label="Writing appearance" className="appearance-panel">
        <div className="appearance-row"><strong>Page settings</strong>
          <button title="Reset appearance" onClick={() => update(defaults)}><RotateCcw size={15} /></button>
        </div>
        <label className="appearance-row">Typeface
          <select style={{ fontFamily: fonts[prefs.font as keyof typeof fonts] }} value={prefs.font} onChange={e => update({ ...prefs, font: e.target.value })}>
            {Object.entries(fonts).map(([name, fontFamily]) => <option key={name} style={{ fontFamily }}>{name}</option>)}
            <option>Custom</option>
          </select>
        </label>
        {prefs.font === "Custom" && <input aria-label="Installed font name" placeholder="Installed font name" value={prefs.custom}
          onChange={e => update({ ...prefs, custom: e.target.value })} />}
        <label className="appearance-row">Size
          <input type="range" style={{"--fill": ((prefs.size - 14) / 18 * 100) + "%"} as React.CSSProperties} min={14} max={32} value={prefs.size} onChange={e => update({ ...prefs, size: +e.target.value })} />
          <output>{prefs.size} px</output>
        </label>
        {group("spacing", "Line spacing", Object.keys(spacing))}
        {group("width", "Page width", Object.keys(widths))}
        {group("theme", "Background", ["Light", "Sepia", "Dark"])}
        <small>{persist ? "Defaults for all documents on this device." : "Applies to this playground only."} Use Format for selected text.</small>
      </section>}
    </div>
  );
}
