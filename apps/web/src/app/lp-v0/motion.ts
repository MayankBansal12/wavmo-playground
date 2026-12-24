// Shared helpers for round 9 motion.

export const motionAllowed = () =>
  typeof window !== "undefined" && !matchMedia("(prefers-reduced-motion: reduce)").matches;

let composited: boolean | undefined;
/**
 * Ambient layers are recomposited every frame. A GPU does that for almost
 * nothing; a software compositor redraws the whole viewport on the CPU and
 * falls to ~12 fps. Machines without a GPU keep the still page.
 */
export function ambientAllowed() {
  if (!motionAllowed()) return false;
  if (composited === undefined) {
    const gl = document.createElement("canvas").getContext("webgl", { failIfMajorPerformanceCaveat: true });
    let renderer = gl ? String(gl.getParameter(gl.RENDERER)) : "";
    // Chrome masks RENDERER; the debug extension names the real one.
    const debug = renderer === "WebKit WebGL" ? gl?.getExtension("WEBGL_debug_renderer_info") : null;
    if (gl && debug) renderer = String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
    composited = !!gl && !/swiftshader|llvmpipe|softpipe|software/i.test(renderer);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return composited;
}

/**
 * The hero's first-load dissolve is an animated image (16 frames, 40 ms
 * apart) that starts with the first paint; resolve once it has finished.
 */
export function dissolveDone() {
  const paint = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? performance.now();
  return new Promise<void>(resolve => setTimeout(resolve, Math.max(0, paint + 750 - performance.now())));
}

const cache = new Map<string, Promise<void>>();
/** Resolve once every image is fetched and decoded, so a layer never pops in half-drawn. */
export function decodeAll(urls: string[]) {
  return Promise.all(urls.map(url => {
    if (!cache.has(url)) {
      const image = new Image();
      image.src = url;
      cache.set(url, image.decode());
    }
    return cache.get(url)!;
  }));
}

/** Toggle data-awake while the element is on screen, so its loops pause off screen. */
export function wakeWhileVisible(node: Element, target: Element = node, margin = "0px") {
  const observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) target.setAttribute("data-awake", "");
    else target.removeAttribute("data-awake");
  }, { rootMargin: margin });
  observer.observe(node);
  return () => observer.disconnect();
}
