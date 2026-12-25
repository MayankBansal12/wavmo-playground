import { useLayoutEffect, useState } from "react";
import { loadDrawingEditor } from "./blocks/drawing";
import { ArrowUpRight } from "lucide-react";

export function Starters({visible, journal, draw, sample, sampleLabel="Explore sample"}: {sampleLabel?:string;visible:boolean; journal: () => void; draw: () => void; sample: () => void}) {
  const [shown, setShown] = useState(visible);
  useLayoutEffect(() => {
    if (visible) { setShown(true); return; }
    if (!shown) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(false); return; }
    const timer = window.setTimeout(() => setShown(false), 155);
    return () => clearTimeout(timer);
  }, [visible, shown]);
  if (!shown && !visible) return null;
  const date = new Date();
  return <div className={visible ? "start-actions" : "start-exit"} inert={!visible} onMouseDown={event => event.preventDefault()}>
    <button onClick={journal}>
      <span className="starter-art calendar-art" aria-hidden="true">
        <span className="leaf">
          <small>{date.toLocaleDateString(undefined, {month:"short"})}</small>
          {date.getDate()}
          <svg viewBox="0 0 80 26" fill="none"><path d="M68 5C24 -3 -14 22 18 23S93 9 66 4Q48 -1 19 10"/></svg>
        </span>
      </span>
      <span>Journal entry<ArrowUpRight /></span>
    </button>
    <button onClick={draw} onPointerEnter={loadDrawingEditor} onFocus={loadDrawingEditor}>
      <span className="starter-art sketch-art" aria-hidden="true">
        <svg viewBox="0 0 164 104" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path className="gesture" d="M15 67Q31 41 48 44C70 46 55 76 73 69C89 65 111 6 91 17C75 25 84 71 129 49M119 48L132 47L126 58" stroke="currentColor" strokeWidth="3.2"/>
          <path className="pointer" d="M94 58L106 88L111 75L125 71Z" fill="#117aff" stroke="white" strokeWidth="2.4"/>
        </svg>
      </span>
      <span>Draw<ArrowUpRight /></span>
    </button>
    <button onClick={sample}>
      <span className="starter-art book-art" aria-hidden="true"><span className="book">Aa</span></span>
      <span>{sampleLabel}<ArrowUpRight /></span>
    </button>
  </div>;
}
