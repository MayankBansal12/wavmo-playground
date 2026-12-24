import mark from "./wordmark.json";

export function Wordmark() {
  return (
    <svg role="img" aria-label="inkwrite" viewBox={mark.viewBox} fill="currentColor" shapeRendering="crispEdges">
      <path d={mark.path} />
    </svg>
  );
}

export function Arrow() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4.5 19.5 19 5M5 5h14v14" />
    </svg>
  );
}
