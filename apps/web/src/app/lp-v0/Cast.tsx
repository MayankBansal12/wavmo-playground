"use client";

import { useEffect, useRef } from "react";
import cast from "./cast.json";
import styles from "./hero.module.css";

export function Cast() {
  const pair = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const actors = pair.current!;
    const painting = actors.closest("section")!.querySelector("img")!;
    const reveal = () => actors.setAttribute("data-ready", "");
    painting.decode().then(reveal, reveal);
    const eyes = actors.querySelectorAll<SVGGElement>("g");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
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
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div ref={pair} className={styles.cast} aria-hidden="true">
      {cast.map(({ width, height, cut, cx, cy, gap }, i) => (
        <div className={i ? styles.glow : styles.drop} key={cut.slice(0, 16)}>
          {!i && <svg className={styles.shadow} viewBox={`0 0 ${width} ${height}`}>
            <path d={cut} fill="#524370" />
          </svg>}
          <svg viewBox={`0 0 ${width} ${height}`}>
            <path d={cut} fill={i ? "var(--marigold)" : "var(--ink)"} />
            <g fill={i ? "var(--ink)" : "var(--paper)"}>
              <ellipse cx={cx} cy={cy} rx="4.6" ry="7.5" />
              <ellipse cx={cx + gap} cy={cy + 1} rx="4.6" ry="7.5" />
            </g>
          </svg>
        </div>
      ))}
    </div>
  );
}
