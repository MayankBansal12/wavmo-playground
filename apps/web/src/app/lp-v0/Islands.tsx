"use client";

import dynamic from "next/dynamic";
import { settled } from "./soon";
import { Activity, lazy, use, type ComponentProps, type ComponentType, type ReactNode } from "react";

// Round 10: no crash, ever. Every client island loads through its own chunk
// and stands on its own:
// - If the chunk fails to load, the import never settles. A boundary that is
//   still suspended while hydrating keeps its server HTML, so the island stays
//   as finished, static HTML and the rest of the page hydrates.
// - The gated islands wait in an <Activity>, not a <Suspense>. While hydrating
//   it holds its server HTML just as Suspense does, but the server writes it in
//   place. React streams a large finished Suspense boundary after the rest of
//   the page and needs JavaScript to put it in place, which left those bands
//   blank with JavaScript off.
// - If this module itself fails to load, or an island throws, the Guard that
//   page.tsx puts around each island (Guard.tsx, a module of its own) keeps a
//   static copy of what was on screen. It never reaches the route's error page.

const never = () => new Promise<never>(() => {});

function island<P extends object>(Lazy: ComponentType<P>, find: (props: P) => Element[], later?: (props: P) => string) {
  return function Island(props: P) {
    const lazy = <Lazy {...props} />;
    return later ? <Activity mode="visible"><Approach name={later(props)} find={() => find(props)}>{lazy}</Approach></Activity> : lazy;
  };
}

// Below the hero, an island hydrates once the visitor scrolls to within a
// screen of it, as soon as someone points, focuses or types inside it, or when
// the page has settled after load and the browser is idle (soon.ts). Being
// near counts only after a scroll, so a band just below the fold on a phone
// doesn't hydrate while the hero is still being read. Until then
// React leaves its server HTML (the finished page) in place, so the first
// hydration is only the header and the hero. One gate per island, kept across
// React's retries. After a client-side navigation there is no server HTML to
// wait on, and the gate is open.
const gates = new Map<string, Promise<void>>();
function approach(name: string, find: () => Element[]) {
  let gate = gates.get(name);
  if (!gate) {
    gate = new Promise<void>(resolve => {
      const nodes = find();
      if (!nodes.length) return resolve();
      const events = ["pointerdown", "focusin", "keydown"];
      const inside = new Set<Element>();
      let scrolled = window.scrollY > 0;
      const open = () => {
        near.disconnect();
        later();
        removeEventListener("scroll", moved);
        for (const type of events) document.removeEventListener(type, wake, true);
        resolve();
      };
      const later = settled(open);
      const wake = (event: Event) => { if (nodes.some(node => node.contains(event.target as Node))) open(); };
      const moved = () => { scrolled = true; if (inside.size) open(); };
      const near = new IntersectionObserver(entries => {
        for (const e of entries) e.isIntersecting ? inside.add(e.target) : inside.delete(e.target);
        if (inside.size && scrolled) open();
      }, { rootMargin: "100% 0px" });
      for (const node of nodes) near.observe(node);
      addEventListener("scroll", moved, { passive: true });
      for (const type of events) document.addEventListener(type, wake, true);
    });
    gates.set(name, gate);
  }
  return gate;
}
function Approach({ name, find, children }: { name: string; find: () => Element[]; children: ReactNode }) {
  if (typeof window !== "undefined") use(approach(name, find));
  return children;
}

const all = (selector: string) => () => Array.from(document.querySelectorAll(selector));
type PlayerProps = ComponentProps<typeof import("./Player").Player>;
type AmbientProps = ComponentProps<typeof import("./Ambient").Ambient>;

// The header, the hero and the entrances hydrate at once: literal
// dynamic(() => import(...)) calls, so Next preloads their chunks.
export const Header = island(dynamic(() => import("./Header").then(m => m.Header).catch(never)), all("#top > header"));
export const Hero = island(dynamic(() => import("./Hero").then(m => m.Hero).catch(never)), all('main > section[aria-labelledby="name"]'));
export const Entrances = island(dynamic(() => import("./Entrances").then(m => m.Entrances).catch(never)), () => []);
// The rest wait for their gate, so in the browser their chunks load then, not
// with the page: React.lazy, which Next doesn't preload. The server requires
// them directly (a branch the client build drops), so they render in place in
// the page HTML rather than as streamed segments.
const server = typeof window === "undefined";
/* eslint-disable @typescript-eslint/no-require-imports */
export const Ending = island(server ? (require("./Ending") as typeof import("./Ending")).Ending
  : lazy(() => import("./Ending").then(m => ({ default: m.Ending })).catch(never)),
  all("#why, #your-turn, #top > footer"), () => "ending");
export const Player = island<PlayerProps>(server ? (require("./Player") as typeof import("./Player")).Player
  : lazy(() => import("./Player").then(m => ({ default: m.Player })).catch(never)),
  ({ id }) => Array.from(document.querySelectorAll(`#${id}-player`)), ({ id }) => "player " + id);
export const Ambient = island<AmbientProps>(server ? (require("./Ambient") as typeof import("./Ambient")).Ambient
  : lazy(() => import("./Ambient").then(m => ({ default: m.Ambient })).catch(never)),
  ({ band }) => Array.from(document.querySelectorAll(`[data-ambient="${band}"]`)), ({ band }) => "ambient " + band);
/* eslint-enable @typescript-eslint/no-require-imports */
