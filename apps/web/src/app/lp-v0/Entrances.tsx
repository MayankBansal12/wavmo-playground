"use client";

import { useEffect } from "react";
import { motionAllowed } from "./motion";

// Each section's heading, then its body, then its card fade and rise 12 px,
// once, the first time they come into view. Only things still below the fold
// at hydration wait, so nothing already on screen ever blinks out, and a slow
// script load leaves the page exactly as rendered.
const SECTIONS = "main > section[id], #why, #your-turn";
const STAGGER = 60;
const LENGTH = 520;

export function Entrances() {
  useEffect(() => {
    if (!motionAllowed()) return;
    const waiting: HTMLElement[] = [];
    for (const section of document.querySelectorAll<HTMLElement>(SECTIONS)) {
      for (const child of Array.from(section.children) as HTMLElement[]) {
        if (child.hasAttribute("data-ambient")) continue;
        if (child.getBoundingClientRect().top <= innerHeight) continue;
        child.dataset.enter = "wait";
        child.dataset.motion = "entrance";
        waiting.push(child);
      }
    }
    const timers: number[] = [];
    function settle(node: HTMLElement) {
      delete node.dataset.enter;
      node.style.removeProperty("--stagger");
      // Keep data-motion: the tracker allows the entrance only on these.
    }
    const observer = new IntersectionObserver(entries => {
      const arriving = entries.filter(e => e.isIntersecting).map(e => e.target as HTMLElement)
        .sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
      arriving.forEach((node, i) => {
        observer.unobserve(node);
        node.style.setProperty("--stagger", `${i * STAGGER}ms`);
        node.dataset.enter = "go";
        timers.push(window.setTimeout(() => settle(node), LENGTH + i * STAGGER + 80));
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    waiting.forEach(node => observer.observe(node));
    // If someone switches motion off mid-visit, show everything at once.
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => { if (media.matches) waiting.forEach(settle); };
    media.addEventListener("change", stop);
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
      media.removeEventListener("change", stop);
    };
  }, []);
  return null;
}
