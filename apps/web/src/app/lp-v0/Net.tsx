"use client";

import { Component, createElement, type ReactNode } from "react";

// Round 10: the last net under the page, from the route's own layout
// (layout.tsx), so it is outside the page's modules. If something fails
// beyond any island guard (Guard.tsx), most often the islands' module failing
// to load while the page hydrates, it shows a static copy of the page (#top,
// read from the DOM before React removes it) instead of an error screen. The
// draft's text is kept by the page's inline script (pen.ts), which puts it
// back into the copied field.

type Snapshot = { attributes: [string, string][]; html: string } | null;

export class Net extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  page?: Snapshot;
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("lp-v0: the page failed and was left as static HTML", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    if (this.page === undefined) {
      const top = document.getElementById("top");
      this.page = top && { attributes: Array.from(top.attributes, a => [a.name, a.value] as [string, string]), html: top.innerHTML };
    }
    const page = this.page;
    if (!page) return null;
    return createElement("div", {
      suppressHydrationWarning: true,
      dangerouslySetInnerHTML: { __html: page.html },
      ref: (node: Element | null) => { for (const [name, value] of page.attributes) node?.setAttribute(name, value); },
    });
  }
}
