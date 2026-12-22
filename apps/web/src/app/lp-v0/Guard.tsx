"use client";

import { Component, createElement, type ReactNode } from "react";

// Round 10: no crash, ever. page.tsx wraps every island in a Guard. The guard
// lives in this small module of its own, outside the islands' module, so when
// that module fails to load (or an island throws) the guard is still there to
// catch it. It then puts back a static copy of what was on screen, read from
// the DOM before React removes it (the server HTML when hydration failed), and
// the page never reaches the route's error screen. Writing in the draft is
// kept by the page's inline script (pen.ts), whatever happens here.

type Snapshot = { tag: string; attributes: [string, string][]; html: string };

export class Guard extends Component<{ find: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  snapshot?: Snapshot[];
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("lp-v0: an island failed and was left as static HTML", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    // Rendering happens before React removes the failed subtree, so the DOM
    // still holds it.
    this.snapshot ??= (this.props.find ? Array.from(document.querySelectorAll(this.props.find)) : []).map(node => ({
      tag: node.tagName.toLowerCase(),
      attributes: Array.from(node.attributes, a => [a.name, a.value] as [string, string]),
      html: node.innerHTML,
    }));
    return this.snapshot.map(({ tag, attributes, html }, i) => createElement(tag, {
      key: i,
      suppressHydrationWarning: true,
      dangerouslySetInnerHTML: { __html: html },
      ref: (node: Element | null) => { for (const [name, value] of attributes) node?.setAttribute(name, value); },
    }));
  }
}

// From this module so it shares the guard's chunk rather than adding one.
export { InlineFonts } from "./InlineFonts";
