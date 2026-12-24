import { Ink } from "@/components/Ink";

// Draw "write." on a native 14px grid so the two-pixel stems stay even
// at toolbar size. The file menu supplies the full accessible name.
export function EditorLogo() {
  return (
    <>
      <Ink size={18} />
      <svg className="write-pixels" aria-hidden="true" width="52" height="14"
        viewBox="0 0 52 14" fill="currentColor" shapeRendering="crispEdges">
        <path d="M0 4h2v7h1v1h2v-1h1V4h2v7h1v1h2v-1h1V4h2v8h-1v1h-1v1H8v-1H6v1H2v-1H1v-1H0Z" />
        <path d="M16 4h2v1h1V4h4v2h-4v1h-1v7h-2Z" />
        <path d="M25 0h2v2h-2ZM25 4h2v10h-2Z" />
        <path d="M31 1h2v3h3v2h-3v5h1v1h2v2h-3v-1h-1v-1h-1V6h-2V4h2Z" />
        <path fillRule="evenodd" d="M40 4h6v1h1v1h1v4h-8v1h1v1h6v1h-1v1h-6v-1h-1v-1h-1V6h1V5h1ZM41 6v1h-1v1h6V7h-1V6Z" />
        <path fill="var(--ink-body, #2b2f8f)" d="M50 12h2v2h-2Z" />
      </svg>
    </>
  );
}
