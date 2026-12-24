"use client";

import { use } from "react";

// DM Sans and Lora, cut to this page's characters (inline-fonts.ts, from
// lp-v0/assets/fonts/build.py), ride in the HTML. On a slow connection the
// HTML is still streaming while the stylesheets wait out their round trip, so
// the faces arrive for free and the hero's type paints without a swap.
//
// Only the server reads the module: `typeof window` is folded at build time, so
// no client chunk carries it, and as a client component its text stays out of
// the RSC payload too. Hydration reads the same text back from the page. After
// a client-side navigation there is no server copy, and fonts.css serves the
// faces as files.
const server = typeof window === "undefined" ? import("./inline-fonts").then(m => m.default) : null;

export function InlineFonts() {
  const css = server ? use(server) : document.getElementById("lp-fonts")?.textContent ?? "";
  return <style id="lp-fonts" dangerouslySetInnerHTML={{ __html: css }} />;
}
