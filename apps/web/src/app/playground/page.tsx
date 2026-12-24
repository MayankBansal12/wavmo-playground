"use client";

import dynamic from "next/dynamic";

// Tiptap, local document storage and the canvas run only in the browser.
const Workspace = dynamic(() => import("@/editor/App").then(module => module.App), {
  ssr: false,
  loading: () => <div className="starting-page" role="status" aria-label="Opening document">
    <span className="inkwrite-mark"/><i/><i/>
  </div>,
});

export default function Playground() {
  return <Workspace />;
}
