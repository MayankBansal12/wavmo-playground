import { useEffect, type RefObject } from "react";
import { motionAllowed } from "./motion";

// Eyes follow the pointer, at most 1.5 screen px, only with a fine pointer and
// only while the characters are on screen. Blinks run on the inner group.
export function useGaze(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const node = root.current;
    if (!node || !motionAllowed() || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const groups = Array.from(node.querySelectorAll<SVGGElement>("[data-gaze]"));
    let visible = false, frame = 0, x = 0, y = 0;
    function look() {
      frame = 0;
      for (const g of groups) {
        const svg = g.ownerSVGElement!;
        const eyes = g.getBoundingClientRect();
        const box = svg.getBoundingClientRect();
        if (!box.width) continue;
        const dx = x - (eyes.left + eyes.width / 2), dy = y - (eyes.top + eyes.height / 2);
        const distance = Math.hypot(dx, dy) || 1;
        // Full 1.5 px once the pointer is a hand's width away; less when close.
        const reach = 1.5 * Math.min(1, distance / 160);
        const unit = svg.viewBox.baseVal.width / box.width;
        g.style.transform = `translate(${(dx / distance * reach * unit).toFixed(3)}px, ${(dy / distance * reach * unit).toFixed(3)}px)`;
      }
    }
    function move(event: PointerEvent) {
      if (event.pointerType !== "mouse" || !visible) return;
      x = event.clientX; y = event.clientY;
      if (!frame) frame = requestAnimationFrame(look);
    }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer.observe(node);
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
    };
  }, [root]);
}
