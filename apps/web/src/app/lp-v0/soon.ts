// Round 10: heavy islands (the editors, KaTeX, the assistant) wait until the
// page has loaded and settled. They start as soon as someone scrolls to within
// about a screen of them, or when the browser is idle a little after load,
// whichever comes first. A band just below the fold therefore doesn't load
// its editor while the hero is still being read and hydrated. Until then the
// server-rendered finished HTML stands in.

/** After load, the browser has this long to settle before idle starts count. */
const settle = 4000;

/** Whether the page has already had its settle time; later waits skip it. */
let calm = false;

/** Call go() once the page has loaded, settled and the browser is idle. Returns a cancel. */
export function settled(go: () => void) {
  let idle = 0, timer = 0;
  const wait = () => {
    // The settle time is spent once per page, not once per caller: a player
    // that mounts after its island's gate opened waits only for idle.
    timer = setTimeout(() => {
      calm = true;
      // Safari has no requestIdleCallback; the timer alone stands in.
      if (typeof requestIdleCallback === "function") idle = requestIdleCallback(go, { timeout: 2000 });
      else go();
    }, calm ? 0 : settle) as unknown as number;
  };
  if (document.readyState === "complete") wait();
  else window.addEventListener("load", wait, { once: true });
  return () => {
    window.removeEventListener("load", wait);
    clearTimeout(timer);
    if (idle) cancelIdleCallback(idle);
  };
}

/** Call start() once, after load, when node is near and the page has scrolled, or the browser idles. Returns a cancel. */
export function soon(node: Element, start: () => void) {
  let done = false, near = false, scrolled = false;
  let observer: IntersectionObserver | undefined;
  const later = settled(() => go());
  const stop = () => {
    observer?.disconnect();
    later();
    window.removeEventListener("load", watch);
    window.removeEventListener("scroll", moved);
  };
  const go = () => {
    if (done) return;
    done = true;
    stop();
    start();
  };
  function moved() {
    scrolled = true;
    window.removeEventListener("scroll", moved);
    if (near) go();
  }
  function watch() {
    scrolled = window.scrollY > 0;
    observer = new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting;
      if (near && scrolled) go();
    }, { rootMargin: "100% 0px" });
    observer.observe(node);
    window.addEventListener("scroll", moved, { passive: true });
  }
  if (document.readyState === "complete") watch();
  else window.addEventListener("load", watch, { once: true });
  return () => { done = true; stop(); };
}
