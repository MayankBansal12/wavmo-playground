"use client";

import { useEffect, useRef } from "react";
import { Character } from "./Character";
import { useGaze } from "./gaze";
import { motionAllowed } from "./motion";
import ink from "@/components/ink.json";
import styles from "./hero.module.css";

export function Cast() {
  const root = useRef<HTMLDivElement>(null);
  useGaze(root);
  useEffect(() => {
    const eyes = root.current!.querySelector<SVGGElement>("[data-eyes]")!;
    let timer: number;
    function schedule() {
      timer = window.setTimeout(() => {
        if (!document.hidden && motionAllowed()) {
          eyes.animate({ transform: ["scaleY(1)", "scaleY(.08)", "scaleY(1)"] }, 120);
        }
        schedule();
      }, 5000 + Math.random() * 3000);
    }
    schedule();
    return () => clearTimeout(timer);
  }, []);

  return (
    <div ref={root} className={styles.cast} aria-hidden="true">
      <div className={styles.drop}>
        <svg className={styles.shadow} viewBox={`0 0 ${ink.width} ${ink.height}`}>
          <path d={ink.cut} fill="#524370" />
        </svg>
        <Character hero />
      </div>
    </div>
  );
}
