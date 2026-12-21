"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { preload } from "react-dom";
import desktopPreview from "./evening.json";
import mobilePreview from "./evening-phone.json";
import { goTo } from "./navigation";
import { Demo } from "./Demo";
import { Cast } from "./Cast";
import { Arrow, Wordmark } from "./Wordmark";
import wide from "./evening.webp";
import wide1440 from "./evening-1440.webp";
import wide2160 from "./evening-2160.webp";
import phone from "./evening-phone.webp";
import phone390 from "./evening-phone-390.webp";
import layers from "./layers.json";
import { ambientAllowed, decodeAll, dissolveDone, motionAllowed, wakeWhileVisible } from "./motion";
import { asset } from "./assets";
import styles from "./hero.module.css";

type Layer = { file?: string; box?: number[]; origin?: number[]; add?: string };
const sets = layers as unknown as Record<string, Record<"base"|"clouds"|"panes"|"curl", Layer>>;
const layer = (file?: string) => asset("layers/" + file);
const pct = (n: number) => `${+(n * 100).toFixed(4)}%`;
const place = ([x, y, w, h]: number[]): CSSProperties => ({ left: pct(x), top: pct(y), width: pct(w), height: pct(h) });

// The painting, split by lp-v0/assets/paint/layers.cjs into bare paper and
// sky plus the clouds, the window light and the page curl. Stacked at rest it
// matches the still exactly; it is revealed in one frame once every layer has
// decoded, after the page has loaded. Reduced motion, or a browser without a GPU
// compositor, never loads it.
function Painting() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = root.current!;
    if (!motionAllowed()) return;
    let active = true, sleep = () => {};
    const start = () => {
      // The GPU probe (a WebGL context) waits for load too, out of hydration.
      if (!active || !ambientAllowed()) return;
      sleep = wakeWhileVisible(node.parentElement!, node);
      const set = Array.from(node.querySelectorAll<HTMLElement>("[data-size]")).find(n => getComputedStyle(n).display !== "none");
      if (!set) return;
      const parts = Array.from(set.querySelectorAll<HTMLElement>("[data-src]"));
      decodeAll(parts.map(n => n.dataset.src!)).then(() => {
        if (!active) return;
        for (const n of parts) n.style.backgroundImage = `url("${n.dataset.src}")`;
        set.setAttribute("data-ready", "");
      }, () => {});
    };
    let timer = 0;
    const later = () => { timer = window.setTimeout(start, 400); };
    if (document.readyState === "complete") later(); else window.addEventListener("load", later, { once: true });
    return () => { active = false; sleep(); clearTimeout(timer); window.removeEventListener("load", later); };
  }, []);
  return <div ref={root} className={styles.painting} data-motion="ambient" aria-hidden="true">
    {(["wide", "phone"] as const).map(size => {
      const { base, clouds, panes, curl } = sets["hero-" + size];
      return <div key={size} className={styles[size]} data-size={size}>
        <i data-src={layer(base.file)} />
        <i className={styles.clouds} data-src={layer(clouds.file)} style={place(clouds.box!)} />
        {/* Window light only ever adds, so one plus-lighter layer carries it. */}
        <i className={styles.panes} data-src={layer(panes.add)} />
        <i className={styles.curl} data-src={layer(curl.file)} style={{
          ...place(curl.box!), transformOrigin: `${pct(curl.origin![0])} ${pct(curl.origin![1])}`,
        }} />
      </div>;
    })}
  </div>;
}

/** The wordmark's ordered-dither dissolve runs once per session (see page.tsx). */
function useDissolve() {
  useEffect(() => {
    const page = document.getElementById("top")!;
    if (page.hasAttribute("data-dissolved")) return;
    try { sessionStorage.setItem("wavmo.dissolved", "1"); } catch {}
    // Swap the print for the plain mark once the last rank is in.
    let active = true;
    dissolveDone().then(() => { if (active) page.setAttribute("data-dissolved", ""); });
    return () => { active = false; };
  }, []);
}

function Plane() {
  return (
    <svg className={styles.plane} viewBox="0 0 105 66" aria-hidden="true">
      <path fill="#f9ebd7" d="m2 22 101-20-45 61-17-24Z"/>
      <path fill="#b0a9bd" d="m41 39-4 18 66-55Z"/>
      <path fill="#897f9d" d="m37 57 24-10L103 2Z"/>
      <path fill="#fffdf0" d="M2 22 103 2 29 34Z"/>
      <path fill="#fff9e5" d="m48 42 55-40-45 61Z"/>
      <path fill="#e3d7cd" d="m48 42 55-40-63 50Z"/>
      <path fill="none" d="M4 22 102 2 59 62M49 42 101 3" stroke="#fffef4" strokeWidth="1.6"/>
    </svg>
  );
}

// The painting at the width it is drawn (it fills the hero, 100vw), from
// assets/paint/hero-sizes.mjs; the originals serve 2× screens.
const wideSet = `${wide1440.src} 1440w, ${wide2160.src} 2160w, ${wide.src} 2880w`;
const phoneSet = `${phone390.src} 390w, ${phone.src} 780w`;
const phoneMedia = "(max-width: 650px)";

export function Hero() {
  useDissolve();
  // In the head, so the painting starts with the stylesheets.
  preload(wide.src, { as: "image", imageSrcSet: wideSet, imageSizes: "100vw", fetchPriority: "high", media: "(min-width: 651px)" });
  preload(phone.src, { as: "image", imageSrcSet: phoneSet, imageSizes: "100vw", fetchPriority: "high", media: phoneMedia });
  return (
    <section className={styles.hero} aria-labelledby="name">
      <picture style={{
        "--landscape": `url("${desktopPreview.preview}")`,
        "--portrait": `url("${mobilePreview.preview}")`,
      } as CSSProperties}>
        <source media={phoneMedia} srcSet={phoneSet} sizes="100vw" />
        <img src={wide.src} srcSet={wideSet} sizes="100vw" width={wide.width} height={wide.height} alt=""
          loading="eager" fetchPriority="high" decoding="async" style={{ color: "transparent" }} />
      </picture>
      <Painting />
      <Plane />
      <h1 id="name"><Wordmark /><span data-print aria-hidden="true" /></h1>
      <p>an editor that makes you want to write</p>
      <p className={styles.detail}>words, maths, drawings and little models that run, on one page.</p>
      <div className={styles.actions}>
        <a className={styles.start} href="#your-turn" onClick={event=>{
          event.preventDefault();
          goTo("your-turn");
        }}>
          start writing <span><Arrow /></span>
        </a>
        <div className={styles.free}><span>free for individuals · assistant included</span><Demo/></div>
      </div>
      <Cast />
    </section>
  );
}
