import cast from "./cast.json";

export function Character({ orb = false }: { orb?: boolean }) {
  const { width, height, cut, cx, cy, gap } = cast[Number(orb)];
  const size = orb ? 5.8 : 9;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" height="16" width={16 * width / height}>
      <path d={cut} fill={orb ? "var(--marigold)" : "var(--ink)"} />
      <g fill={orb ? "var(--ink)" : "var(--paper)"}>
        {[cx, cx + gap].map(x => <ellipse key={x} cx={x} cy={cy} rx={size} ry={size * 1.35} />)}
      </g>
    </svg>
  );
}
