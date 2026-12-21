"use client";

import { useEffect, useRef } from "react";
import { Character } from "./Character";
import { goTo } from "./navigation";
import { Arrow, Wordmark } from "./Wordmark";
import layers from "./layers.json";
import mark from "./wordmark.json";
import { ambientAllowed, motionAllowed } from "./motion";
import { makeSky } from "./night";
import { asset } from "./assets";
import styles from "./footer.module.css";

const sky = layers as unknown as Record<string, { sky: { file: string; mask: string } }>;

// The dithered night sky: drawn on twos (12 fps), only while on screen.
// Its outline (under the curled sheet, above the ground) is in its alpha.
function NightSky() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current!;
    if (!ambientAllowed()) return;
    const footer = node.parentElement!;
    let active = true, frame = 0, timer = 0, visible = false;
    let draw: ((t: number) => void) | undefined;
    const size = matchMedia("(max-width: 650px)").matches ? "phone" : "wide";
    // A timer, not a rAF loop: asking for a frame only when there is one to
    // draw keeps the page from producing sixty main-thread frames a second.
    function tick() {
      timer = window.setTimeout(tick, 1000 / 12);
      if (!frame) frame = requestAnimationFrame(now => { frame = 0; draw?.(now); });
    }
    const stop = () => { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = 0; };
    const run = () => { if (visible && draw && !timer) tick(); };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) run();
      else stop();
    });
    // Build it a screen ahead, so the sky is already printed on arrival.
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      makeSky(node, asset("layers/" + sky["dusk-" + size].sky.file), asset("layers/" + sky["dusk-" + size].sky.mask)).then(s => {
        if (!active) return;
        s.draw(performance.now());
        node.setAttribute("data-ready", "");
        draw = s.draw;
        run();
      }, () => {});
    }, { rootMargin: "100% 0px" });
    near.observe(footer);
    observer.observe(footer);
    return () => { active = false; stop(); observer.disconnect(); near.disconnect(); };
  }, []);
  return <canvas ref={canvas} className={styles.sky} data-motion="ambient" aria-hidden="true" />;
}

// Print misregistration: a marigold and a cool plate start 3–4 px out of
// register and snap in over three frames at 12 fps, with one frame where a
// horizontal slice of the key plate slips. Hover replays it, at most every 2 s.
const step = { easing: "steps(1, end)" };
function misprint(root: HTMLElement) {
  const [warm, cool, rest, slice, key] = Array.from(root.children) as HTMLElement[];
  const plate = (dx: number, dy: number) => [
    { transform: `translate(${dx}px, ${dy}px)`, opacity: 1, ...step },
    { transform: `translate(${dx * .6}px, ${dy * .6}px)`, opacity: 1, ...step },
    { transform: `translate(${dx * .25}px, 0px)`, opacity: 1, ...step },
    { transform: "none", opacity: 0 },
  ];
  const timing = { duration: 250 };
  warm.animate(plate(-3.5, 1), timing);
  cool.animate(plate(3.5, -1), timing);
  // Frame 2 only: the key drops out, its two halves stand in, one slipped.
  const frame2 = [{ opacity: 0, ...step }, { opacity: 1, ...step }, { opacity: 0, ...step }, { opacity: 0 }];
  rest.animate(frame2, timing);
  slice.animate([{ opacity: 0, transform: "none", ...step }, { opacity: 1, transform: "translateX(5px)", ...step }, { opacity: 0, transform: "none", ...step }, { opacity: 0 }], timing);
  key.animate([{ opacity: 1, ...step }, { opacity: 0, ...step }, { opacity: 1, ...step }, { opacity: 1 }], timing);
}

function Mark() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = root.current!;
    if (!motionAllowed()) return;
    let last = -Infinity;
    const play = () => {
      const now = performance.now();
      if (now - last < 2000) return;
      last = now;
      misprint(node);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      play();
    }, { threshold: .6 });
    observer.observe(node);
    const hover = (e: PointerEvent) => { if (e.pointerType === "mouse") play(); };
    node.addEventListener("pointerenter", hover);
    return () => { observer.disconnect(); node.removeEventListener("pointerenter", hover); };
  }, []);
  const plate = (tone: "warm" | "cool") =>
    <svg className={styles.plate} viewBox={mark.viewBox} shapeRendering="crispEdges" aria-hidden="true">
      <defs>
        <pattern id={"halftone-" + tone} width="1.5" height="1.5" patternUnits="userSpaceOnUse" patternTransform="rotate(15)">
          <rect width="1.5" height="1.5" fill={tone === "warm" ? "#f2a71b" : "#62b6ec"} />
          <circle cx=".75" cy=".75" r=".42" fill={tone === "warm" ? "#ffd77a" : "#a9dcff"} />
        </pattern>
      </defs>
      <path d={mark.path} fill={`url(#halftone-${tone})`} />
    </svg>;
  const part = (className: string | undefined) =>
    <svg className={className} viewBox={mark.viewBox} fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
      <path d={mark.path} />
    </svg>;
  return <div ref={root} className={styles.mark} data-motion="response">
    {plate("warm")}
    {plate("cool")}
    {part(styles.rest)}
    {part(styles.slice)}
    <Wordmark />
  </div>;
}

export function Footer(){
  return <footer className={styles.footer}>
    <NightSky/>
    <Mark/>
    <p>write something you&apos;d want to read again.</p>
    <a href="#your-turn" onClick={e=>{e.preventDefault();goTo("your-turn")}}>
      start writing <span><Arrow/></span>
    </a>
    <div className={styles.pair} aria-hidden><Character/><Character orb/></div>
    <small>© 2026 wavmo · free for individuals · assistant included</small>
  </footer>;
}
