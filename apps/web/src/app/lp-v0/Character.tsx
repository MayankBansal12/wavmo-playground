import { useId } from "react";
import cast from "./cast.json";

export function Character({ orb = false, hero = false }: { orb?: boolean; hero?:boolean }) {
  const { width, height, cut, cx, cy, gap } = cast[Number(orb)];
  const size = hero ? 4.6 : orb ? 5.8 : 9;
  const id = useId();
  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true"
      height={hero?undefined:16} width={hero?undefined:16 * width / height}>
      <defs>
        <filter id={id} colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency=".041" numOctaves="2" result="edge"/>
          <feDisplacementMap in="SourceGraphic" in2="edge" scale="4" xChannelSelector="R" yChannelSelector="G" result="paper"/>
          <feTurbulence baseFrequency=".58" numOctaves="3" type="fractalNoise"/>
          <feColorMatrix type="saturate" values="0"/>
          <feComposite in2="paper" operator="in"/>
          <feComposite in2="paper" operator="arithmetic" k2=".25" k3=".88"/>
        </filter>
      </defs>
      <path d={cut} filter={`url(#${id})`} fill={orb ? "var(--marigold)" : "var(--ink)"} />
      {/* The outer group looks toward the pointer (gaze.ts); the inner one blinks. */}
      <g data-gaze>
        <g data-eyes fill={orb ? "var(--ink)" : "var(--paper)"}>
          {[cx, cx + gap].map(x => <ellipse key={x} cx={x} cy={cy} rx={size} ry={size * 1.35} />)}
        </g>
      </g>
    </svg>
  );
}
