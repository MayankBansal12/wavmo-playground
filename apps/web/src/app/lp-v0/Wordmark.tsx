export const markBox = "0 0 440 84";
export function Lettering({ solid = false, fill = "currentColor" }: { solid?: boolean; fill?: string }) {
  return (
    <text
      style={{ textTransform: "none" }}
      x="4"
      y="77"
      textLength="432"
      lengthAdjust="spacingAndGlyphs"
      fontFamily={solid ? "Syahi Solid" : "Syahi"}
      fontWeight="700"
      fontSize="100"
      fill={fill}
    >
      inkwrite.
    </text>
  );
}
export function Wordmark({ solid = false }: { solid?: boolean }) {
  return (
    <svg role="img" aria-label="inkwrite" viewBox={markBox}>
      <Lettering solid={solid} />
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
