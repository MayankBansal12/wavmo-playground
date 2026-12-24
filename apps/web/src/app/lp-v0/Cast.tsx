"use client";

import { useEffect, useRef } from "react";
import { Character } from "./Character";
import { useGaze } from "./gaze";
import { dissolveDone } from "./motion";
import cast from "./cast.json";
import styles from "./hero.module.css";

export function Cast() {
  const pair = useRef<HTMLDivElement>(null);
  useGaze(pair);
  useEffect(() => {
    const actors = pair.current!;
    const painting = actors.closest("section")!.querySelector("img")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    // On the first visit the wordmark dissolves first; the cast rises after it.
    const dissolving = !reduced.matches && !document.getElementById("top")!.hasAttribute("data-dissolved");
    let active = true;
    const reveal = () => { if (active) actors.setAttribute("data-ready", ""); };
    Promise.allSettled([painting.decode(), dissolving ? dissolveDone() : null]).then(reveal);
    const eyes = actors.querySelectorAll<SVGGElement>("[data-eyes]");
    let last = 0;
    const timers: number[] = [];
    function schedule(i: number, delay = 5000 + Math.random() * 3000) {
      timers[i] = window.setTimeout(() => {
        const now = performance.now();
        if (now - last < 400) return schedule(i, 460);
        if (!document.hidden && !reduced.matches) {
          eyes[i].animate({ transform: ["scaleY(1)", "scaleY(.08)", "scaleY(1)"] }, 120);
          last = now;
        }
        schedule(i);
      }, delay);
    }
    eyes.forEach((_, i) => schedule(i));
    return () => { timers.forEach(clearTimeout); active = false; };
  }, []);

  return (
    <div ref={pair} className={styles.cast} aria-hidden="true">
      {cast.map(({ width, height, cut }, i) => (
        <div className={i ? styles.glow : styles.drop} key={cut.slice(0, 16)}>
          {!i && <svg className={styles.shadow} viewBox={`0 0 ${width} ${height}`}>
            <path d={cut} fill="#524370" />
          </svg>}
          <Character hero orb={i===1}/>
        </div>
      ))}
    </div>
  );
}
