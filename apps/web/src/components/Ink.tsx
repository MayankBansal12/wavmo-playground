import ink from "./ink.json";

// Ink's original silhouette. Wider eyes stay legible at toolbar sizes.
export function Ink({ size = 20 }: { size?: number }) {
  const { width, height, cut, cx, cy, gap } = ink;
  const radius = size <= 24 ? 10 : size <= 48 ? 7 : 4.6;
  return (
    <svg className="ink-mascot" aria-hidden="true" width={size} height={size}
      viewBox={`${(width - height) / 2} 0 ${height} ${height}`}>
      <path fill="var(--ink-body, #2b2f8f)" d={cut} />
      <g fill="var(--ink-eyes, #fbf6ea)">
        {[cx, cx + gap].map(x => <ellipse key={x} cx={x} cy={cy} rx={radius} ry={radius * 1.35} />)}
      </g>
    </svg>
  );
}
