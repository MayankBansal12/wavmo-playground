"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import type { Editor as TiptapEditor, JSONContent } from "@tiptap/react";
import { ArrowUpRight, Baseline, PanelLeft, RotateCcw } from "lucide-react";
import { Appearance, useAppearance } from "@/editor/Appearance";
import { scenes } from "@/editor/examples";
import { sampleDoc } from "@/editor/sample";
import { fonts } from "@/editor/typography";
import { syncTextSelection } from "@/editor/links";

const Editor = dynamic(() => import("@/editor/Editor").then(m => m.Editor), { ssr: false });
const faces = { Sans: "DM Sans", Serif: "Lora", Mono: "IBM Plex Mono", Hand: "Kalam" } as const;
const firstLine = { head: 1, scroll: 0 };
const sections = ["Typography", "Color", ...Object.keys(scenes)];

function TypeSpecimen() {
  const [face, change] = useState<keyof typeof faces>("Sans");
  return <div className="specimen">
    <div className="type-study" data-face={face}>
      <span>The art of</span>
      <h1 key={face} style={{fontFamily:fonts[face]}}>Writing</h1>
      <svg viewBox="0 0 440 56" fill="none" aria-hidden="true">
        <path d="M8 35C132 14 317 1 418 17C357 12 207 29 162 41Q247 26 319 32" stroke="var(--accent)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4" pathLength="1"/>
      </svg>
    </div>
    <div className="study-tools" role="group" aria-label="Typeface">
      {(Object.keys(faces) as (keyof typeof faces)[]).map(f =>
        <button key={f} aria-pressed={f===face} onClick={()=>change(f)}>{faces[f]}</button>)}
    </div>
  </div>;
}

function ColorSpecimen({theme}: {theme:string}) {
  const [note, setNote] = useState("Select a color to copy its value");
  async function copy(button: HTMLButtonElement) {
    const value = getComputedStyle(button).backgroundColor;
    try { await navigator.clipboard.writeText(value); setNote("Copied " + value); }
    catch { setNote(value); }
  }
  return <div className="specimen">
    <div className="swatch-fan">
      {["bg","faint","line","muted","text","accent"].map((role, index) =>
        <button key={role} onClick={e => copy(e.currentTarget)} aria-label={"Copy " + role}
          style={{backgroundColor:"var(--"+role+")", "--tilt":(index-2.5)*10+"deg"} as React.CSSProperties}>
          <span>--{role}</span>
        </button>)}
    </div>
    <output>{theme} · {note}</output>
  </div>;
}

export function Playground() {
  const [section, choose] = useState(sections[0]);
  const [docs, setDocs] = useState(scenes);
  const [revision, reset] = useState(0);
  const [outline, showOutline] = useState(false);
  const [pinned, pin] = useState(false);
  const [search, find] = useState(false);
  const instance = useRef<TiptapEditor | null>(null);
  const appearance = useAppearance(false);
  const doc = docs[section];
  const change = (next: string) => {
    choose(next);
    showOutline(false);
    find(false);
    pin(false);
  };
  return <div className="app study" style={appearance.style} data-theme={appearance.prefs.theme}>
    <header className="study-head" onPointerDownCapture={() => syncTextSelection(instance.current)}>
      <a href="/" title="Return to Inkwrite"><span className="inkwrite-mark"/> Inkwrite <ArrowUpRight size={14}/></a>
      <span>Design playground</span>
      <div>
        {doc && <>
          <button title="Reset example" aria-label="Reset example" onClick={() => {
            setDocs({...docs, [section]:scenes[section]});
            reset(n=>n+1);
          }}><RotateCcw size={16}/></button>
          <button title="Outline" aria-label="Outline" aria-pressed={outline} onClick={()=>showOutline(!outline)}><PanelLeft size={16}/></button>
          <button title="Format" aria-label="Format" aria-pressed={pinned} onMouseDown={e=>e.preventDefault()} onClick={()=>pin(!pinned)}><Baseline size={16}/></button>
        </>}
        {section !== "Typography" && <Appearance {...appearance} resume={()=>instance.current?.view.focus()}/>}
      </div>
    </header>
    <div className="study-body">
      <nav className="study-index" aria-label="Examples">
        {sections.map((name,i) => <button key={name} aria-current={section===name ? "page":undefined}
          onClick={e => {
            change(name);
            e.currentTarget.scrollIntoView({block:"nearest",inline:"nearest"});
          }}><span aria-hidden="true">0{i+1}</span>{name}</button>)}
      </nav>
      {section === "Typography" ? <TypeSpecimen/> : section === "Color" ?
        <ColorSpecimen key={appearance.prefs.theme} theme={appearance.prefs.theme}/> :
        <div className="study-page">
          <Editor key={section+revision} resumeAt={firstLine} instance={instance} pinned={pinned} initial={doc}
            onChange={value=>setDocs(prev=>({...prev,[section]:value}))} active focus={false}
            outline={outline} closeOutline={()=>showOutline(false)} search={search} closeSearch={()=>find(false)}
            find={()=>find(true)} showSample={()=>{setDocs({...docs,[section]:sampleDoc});reset(n=>n+1);}}/>
        </div>}
    </div>
    {doc && <footer>These examples reset on reload. Your draft stays unchanged.</footer>}
  </div>;
}
