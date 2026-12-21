"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import layers from "./layers.json";
import { ambientAllowed, decodeAll, wakeWhileVisible } from "./motion";
import { asset } from "./assets";
import styles from "./ambient.module.css";

// The painted bands breathe on their own layers, made by
// lp-v0/assets/paint/layers.cjs from the same painter as the still image:
// - leaf: the branch shadow sways about its stem, over a patch of bare paper;
// - lamp: one smooth layer that turns the lamp pool down (normal alpha, no
//   blend mode). Opacity 0 is the painting exactly; 1 is the lamp off;
// - spill (maths only): the switch-on light past the card, gone after ~2 s;
// - motes drifting up through the pool, and a stepped paper grain.
// Nothing here renders with reduced motion, and nothing loads until near.

export type Band = "late" | "pool" | "evening" | "note" | "turn";
type Layer = { file?: string; box?: number[]; origin?: number[]; patch?: string; patchBox?: number[] };
type Set = { leaf?: Layer; pool?: Layer };
const all = layers as unknown as Record<string, Set>;
const layer = (file?: string) => asset("layers/" + file);
const pct = (n: number) => `${+(n * 100).toFixed(4)}%`;
const place = ([x, y, w, h]: number[]): CSSProperties => ({ left: pct(x), top: pct(y), width: pct(w), height: pct(h) });

// [left %, top %, rise px, seconds, delay s, size px, opacity]
type Mote = [number, number, number, number, number, number, number];
const motes: Partial<Record<Band, { wide: Mote[]; phone: Mote[] }>> = {
  pool: {
    wide: [[10, 70, 120, 14, 0, 2, .3], [15.5, 82, 90, 17, 3.5, 1, .26], [19, 62, 140, 12, 6, 1.5, .22], [13, 56, 100, 16, 9, 1, .3],
      [82, 74, 130, 15, 1.5, 2, .26], [86.5, 64, 100, 13, 5, 1, .3], [90, 84, 110, 18, 8, 1.5, .22], [84, 52, 90, 16, 11, 1, .28]],
    phone: [[2.6, 58, 90, 15, 0, 1.5, .28], [3.8, 80, 70, 17, 5, 1, .24], [96.2, 66, 100, 14, 2.5, 1.5, .3], [97, 86, 80, 16, 8, 1, .22], [95.6, 48, 70, 13, 11, 1, .26], [2.8, 40, 60, 18, 13, 1, .22]],
  },
  note: {
    wide: [[76, 64, 110, 15, 0, 1.5, .3], [80.5, 78, 90, 17, 4, 1, .24], [84, 54, 130, 13, 7, 2, .22], [78, 44, 80, 16, 10, 1, .28],
      [88, 70, 100, 14, 2, 1, .26], [24, 72, 90, 18, 6, 1, .2]],
    phone: [[95.5, 62, 90, 15, 0, 1.5, .28], [97, 80, 70, 17, 6, 1, .22], [96, 44, 80, 14, 3, 1, .26], [3, 70, 80, 16, 9, 1, .2], [2.6, 52, 60, 18, 12, 1, .22], [96.8, 30, 60, 13, 14, 1, .2]],
  },
  turn: {
    wide: [[12, 72, 120, 15, 0, 2, .26], [17, 58, 100, 13, 4, 1, .3], [20.5, 82, 90, 17, 7.5, 1, .22], [80, 66, 130, 14, 2, 1.5, .28],
      [85, 80, 90, 16, 5.5, 1, .24], [88.5, 54, 110, 18, 9, 1.5, .22], [15, 46, 80, 16, 11, 1, .24]],
    phone: [[2.8, 64, 90, 15, 0, 1.5, .26], [3.6, 82, 70, 17, 6, 1, .22], [96.4, 70, 100, 14, 2.5, 1.5, .28], [97, 50, 70, 16, 9, 1, .24], [96, 88, 60, 13, 12, 1, .22], [2.6, 46, 60, 18, 14, 1, .2]],
  },
};

const sway: Record<Band, number> = { late: 10, pool: 11, evening: 9, note: 10, turn: 9.5 };

function Size({ band, size }: { band: Band; size: "wide" | "phone" }) {
  const set = all[`${band}-${size}`] ?? {};
  const { leaf, pool } = set;
  return <div className={styles[size]} data-size={size}>
    {leaf && <>
      <i className={styles.patch} data-src={layer(leaf.patch)} style={place(leaf.patchBox!)} />
      <i className={styles.leaf} data-src={layer(leaf.file)} style={{
        ...place(leaf.box!),
        transformOrigin: `${pct(leaf.origin![0])} ${pct(leaf.origin![1])}`,
        "--sway": `${sway[band]}s`,
      } as CSSProperties} />
    </>}
    {pool && <i className={styles.lamp} data-lamp data-src={layer(pool.file)} />}
    {motes[band]?.[size].map(([x, y, rise, seconds, delay, px, alpha], i) =>
      <b key={i} className={styles.mote} style={{
        left: `${x}%`, top: `${y}%`, width: px, height: px,
        "--rise": `${-rise}px`, "--mote": `${seconds}s`, "--delay": `${delay}s`, "--alpha": alpha,
      } as CSSProperties} />)}
  </div>;
}

export function Ambient({ band, lampOn = false }: { band: Band; lampOn?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = root.current!;
    if (!ambientAllowed()) return;
    const section = node.parentElement!;
    let seen = false, timer = 0;
    let lamp: Element[] = [];
    const spill = node.nextElementSibling?.hasAttribute("data-spill") ? node.nextElementSibling as HTMLElement : null;
    const card = section.querySelector<HTMLElement>("[data-id]") ?? section;
    // "The lamp comes on": its own beat once the card has landed, and only if
    // the dimmer was ready (so the band was seen with the lamp off).
    function switchOn() {
      const off = lamp.filter(n => n.hasAttribute("data-off"));
      if (!off.length) return;
      // Two quick dips, like a filament catching, then full over ~700 ms.
      const flicker = { duration: 720, easing: "cubic-bezier(.2,.7,.2,1)" };
      const lit = [0, .65, .2, .7, .38, 1], at = [0, .1, .2, .34, .44, 1];
      for (const n of off) {
        // The resting state (and its breathing) takes over only once the
        // flicker is done: a CSS animation that starts under a script one on
        // the same property is never composited, and would cost a main-thread
        // frame every frame for as long as the band is on screen.
        const on = n.animate(lit.map((l, i) => ({ opacity: 1 - l, offset: at[i] })), { ...flicker, fill: "forwards" });
        on.finished.then(() => { n.removeAttribute("data-off"); on.cancel(); }, () => {});
      }
      if (!spill) return;
      // The switch-on light spills past the card onto the paper and the pencil,
      // flickering with the lamp, then settles back into the painted pool.
      const s = section.getBoundingClientRect(), c = card.getBoundingClientRect();
      const x = c.left - s.left + c.width / 2, y = c.top - s.top + c.height / 2;
      spill.style.setProperty("--spill", `${c.width / 2 + 340}px ${c.height / 2 + 120}px at ${x}px ${y}px`);
      spill.setAttribute("data-on", "");
      const peak = .8;
      spill.animate(lit.map((l, i) => ({ opacity: l * peak, offset: at[i] })), { ...flicker, fill: "forwards" });
      spill.animate([{ opacity: peak }, { opacity: peak, offset: .17 }, { opacity: 0 }],
        { delay: 720, duration: 1450, easing: "ease-in-out" }).finished.then(() => {
          spill.removeAttribute("data-on");
          spill.getAnimations().forEach(a => a.cancel());
        }, () => {});
    }
    const lampObserver = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      seen = true;
      lampObserver.disconnect();
      const settle = () => { timer = window.setTimeout(card.hasAttribute("data-enter") ? settle : switchOn, card.hasAttribute("data-enter") ? 80 : 180); };
      settle();
    }, { threshold: .75 });
    if (lampOn) lampObserver.observe(card);

    let loaded = "";
    async function load() {
      const set = Array.from(node.querySelectorAll<HTMLElement>("[data-size]")).find(n => n.offsetParent || getComputedStyle(n).display !== "none");
      if (!set || loaded === set.dataset.size) return;
      loaded = set.dataset.size!;
      const parts = Array.from(set.querySelectorAll<HTMLElement>("[data-src]"));
      try { await decodeAll(parts.map(n => n.dataset.src!)); } catch { return; }
      for (const n of parts) n.style.backgroundImage = `url("${n.dataset.src}")`;
      lamp = Array.from(set.querySelectorAll("[data-lamp]"));
      if (lampOn && !seen) for (const off of lamp) off.setAttribute("data-off", "");
      set.setAttribute("data-ready", "");
    }
    // Once the page has loaded, load a screen ahead; run only while on screen.
    const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) load(); }, { rootMargin: "100% 0px" });
    const sleep = wakeWhileVisible(section, node);
    const watch = () => near.observe(section);
    if (document.readyState === "complete") watch(); else window.addEventListener("load", watch, { once: true });
    const phone = matchMedia("(max-width: 650px)");
    const resize = () => { loaded = ""; load(); };
    phone.addEventListener("change", resize);
    return () => {
      near.disconnect(); sleep(); lampObserver.disconnect(); clearTimeout(timer);
      window.removeEventListener("load", watch);
      phone.removeEventListener("change", resize);
    };
  }, [lampOn]);

  return <>
    <div ref={root} className={styles.ambient} data-ambient={band} data-motion="ambient" aria-hidden="true">
      <Size band={band} size="wide" />
      <Size band={band} size="phone" />
      <i className={styles.grain} />
    </div>
    {/* Beside the layer, not in it, so its screen blend reaches the painting. */}
    {lampOn && <i className={styles.spill} data-spill data-ambient={band} data-motion="ambient" aria-hidden="true" />}
  </>;
}
