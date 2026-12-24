// Round 10 · the pen. page.tsx inlines these functions into the HTML (as
// source text, so they can't fail to load with a script chunk). They keep
// every keystroke meant for the draft, from the first paint until the editor
// has taken over, whatever React or the network is doing meanwhile.
//
// Everything listens on window in the capture phase, ahead of React. React's
// own capture listener on the document stops a click or key aimed at a part of
// the page it is still hydrating, so a listener anywhere later would miss it.
//
// - "start writing" (hero, nav, footer): the pen makes the jump and focuses the
//   plain field in the same gesture. The hydrated link does the same afterwards
//   (navigation.ts), so its scroll simply carries on. Once the editor is in
//   charge, the pen asks it to take the pen (the "take-pen" event).
// - Once someone has asked for the draft (that link, or focusing the field),
//   keys that would land anywhere but a text field (the page itself, or the
//   link just pressed) are held, and typed into the field or the editor as
//   soon as either can take them.
// - Every input in the plain field is saved at once, in memory and in
//   localStorage, so it survives an island failing, the page failing, or a
//   reload. A plain field that appears empty (after a reload, or rebuilt as a
//   static copy) gets the saved text back.
// - The editor (Takeaway.tsx) takes the text, caret, focus and any held keys
//   from the field in one frame, then sets `live` and keeps the draft itself.

import { draftKey, type Pen } from "./draft";
import { films, startFilm, type Films } from "./film";

function pen(key: string) {
  const top = document.getElementById("top")!;

  // The page itself outlives a failed load. If React drops the page for an
  // error screen (a chunk failing after hydration started, beyond the guards
  // in Guard.tsx and Net.tsx, whose own chunks can fail too), put the page
  // back: the same nodes, still holding whatever was typed, with the error
  // screen hidden. Code that ships in the HTML is the only code that can't
  // fail to arrive.
  let rescued = false;
  const keep = new MutationObserver(() => {
    if (!top.isConnected && !document.getElementById("top")) {
      rescued = true;
      document.body.prepend(top);
    }
    // The error screen can arrive a commit later; keep it hidden.
    if (rescued) for (const el of Array.from(document.body.children)) {
      // Inline, since the error screen sets its own display inline.
      if (el !== top && !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(el.tagName) && !el.tagName.includes("-")) (el as HTMLElement).style.display = "none";
    }
  });
  keep.observe(document.documentElement, { childList: true });
  keep.observe(document.body, { childList: true });

  const P: Pen = {
    text: null, head: 0, held: [], armed: false, live: false, composing: false, starter: undefined,
    take() { const keys = P.held; P.held = []; P.live = true; observer.disconnect(); return keys; },
  };
  window.__pen = P;
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved && typeof saved.text === "string") { P.text = saved.text; P.head = Math.min(saved.head ?? saved.text.length, saved.text.length); P.starter = saved.starter; }
  } catch {}

  const turn = () => document.getElementById("your-turn");
  const plain = (): HTMLTextAreaElement | null => document.querySelector("#your-turn textarea");
  const usable = () => { const f = plain(); return f && f.getClientRects().length ? f : null; };
  const smooth = () => !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const save = (f: HTMLTextAreaElement) => {
    P.text = f.value;
    P.head = f.selectionEnd;
    try { localStorage.setItem(key, JSON.stringify({ text: f.value, head: f.selectionEnd })); } catch {}
  };
  // The three ways to start (round 11). The section carries the current one
  // (data-starter) and whether the page holds the visitor's own words
  // (data-written), when the choices step back. Takeaway.tsx keeps both once
  // the editor is in charge.
  const mark = () => {
    const section = turn();
    if (!section) return;
    const f = plain();
    if (P.starter) section.dataset.starter = P.starter;
    else delete section.dataset.starter;
    section.toggleAttribute("data-written", !P.starter && !!f?.value);
    for (const b of Array.from(section.querySelectorAll("[data-start]"))) b.setAttribute("aria-pressed", String(b.getAttribute("data-start") === P.starter));
  };
  const type = (f: HTMLTextAreaElement, keys: string[]) => {
    for (const k of keys) {
      if (k === "\b") {
        const at = f.selectionStart;
        if (at !== f.selectionEnd) f.setRangeText("", at, f.selectionEnd, "end");
        else if (at > 0) f.setRangeText("", at - 1, at, "end");
      } else f.setRangeText(k, f.selectionStart, f.selectionEnd, "end");
    }
    save(f);
  };
  // Give held keys to the plain field once it is on the page.
  const deliver = () => {
    if (P.live || !P.held.length) return;
    const f = usable();
    if (!f) return;
    if (document.activeElement !== f) f.focus({ preventScroll: true });
    type(f, P.held.splice(0));
  };
  // A plain field that appears empty gets the saved draft back.
  let filled: HTMLTextAreaElement | null = null;
  const fill = () => {
    const f = plain();
    if (!f || f === filled) return;
    filled = f;
    if (!f.value && P.text) {
      f.value = P.text;
      f.setSelectionRange(P.head, P.head);
    }
    mark();
    deliver();
  };
  const observer = new MutationObserver(fill);
  observer.observe(document, { childList: true, subtree: true });
  addEventListener("DOMContentLoaded", fill);

  let tries = 0;
  const jump = () => {
    const section = turn(), f = usable();
    if (!section || (!f && !P.live)) {
      if (++tries < 900) requestAnimationFrame(jump);
      return;
    }
    section.scrollIntoView({ block: "start", behavior: smooth() ? "smooth" : "instant" });
    if (P.live) section.dispatchEvent(new Event("take-pen"));
    else { f!.focus({ preventScroll: true }); deliver(); }
  };
  // A choice before the editor is in charge is kept, and the editor opens
  // with it (Takeaway.tsx); afterwards the editor makes it. Never over the
  // visitor's own words: then the choices have stepped back.
  addEventListener("click", (e: MouseEvent) => {
    const choice = (e.target as Element).closest?.("[data-start]");
    if (!choice) return;
    e.preventDefault();
    const name = choice.getAttribute("data-start")!, section = turn();
    if (P.live) { section?.dispatchEvent(new CustomEvent("starter", { detail: name })); return; }
    if (section?.hasAttribute("data-written")) return;
    P.starter = P.starter === name ? undefined : name;
    // A starter restored as plain text gives way to the new choice.
    const f = plain();
    if (f?.value) { f.value = ""; save(f); }
    mark();
    section?.dispatchEvent(new Event("starter-pending"));
  }, true);
  addEventListener("click", (e: MouseEvent) => {
    const link = (e.target as Element).closest?.('a[href="#your-turn"]');
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    P.armed = true;
    tries = 0;
    jump();
  }, true);
  const inside = (t: EventTarget | null) => !!(t instanceof Node && turn()?.contains(t));
  addEventListener("focusin", e => {
    if (e.target === plain()) { P.armed = true; deliver(); }
    else if (e.target !== document.body && !inside(e.target)) P.armed = false;
  }, true);
  addEventListener("pointerdown", e => {
    const t = e.target as Element;
    if (!inside(t) && !t.closest?.('a[href="#your-turn"]')) P.armed = false;
  }, true);
  addEventListener("input", e => {
    if (P.live || e.target !== plain()) return;
    save(e.target as HTMLTextAreaElement);
    // Their own words (an edit to a restored starter too): the choices step back.
    P.starter = undefined;
    mark();
  }, true);
  addEventListener("compositionstart", () => { P.composing = true; }, true);
  addEventListener("compositionend", () => { P.composing = false; }, true);
  addEventListener("keydown", (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const editable = t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    if (P.live || !P.armed || editable || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key === "Enter" ? "\n" : e.key === "Backspace" ? "\b" : e.key;
    if (k.length !== 1) return;
    e.preventDefault();
    if (k === "\b" && P.held.length) P.held.pop();
    else P.held.push(k);
    deliver();
  }, true);
}

// The first thing in the page, before the header and hero are parsed, so no
// frame can show the hero without these marks (a frame painted before a later
// script ran used to swap the wordmark for its print and shift the hero):
// - skip the wordmark's dissolve if this session has seen it, and hold each
//   band on its preview until its painting decodes;
// - hide a decorative image that fails (a dropped connection), so the band
//   keeps its preview and never shows a broken-image icon.
function first() {
  const top = document.getElementById("top")!;
  try {
    top.setAttribute("data-painting", "");
    if (sessionStorage.getItem("wavmo.dissolved")) {
      top.setAttribute("data-dissolved", "");
      top.setAttribute("data-seen", "");
    }
  } catch {}
  addEventListener("error", e => {
    const t = e.target;
    if (t instanceof HTMLImageElement && t.alt === "") t.style.visibility = "hidden";
  }, true);
}

// Before the demo's island has hydrated, "watch the demo" opens the page's own
// dialog and plays the film that suits the screen and the connection
// (film.ts), rather than following the link to the desktop file. The dialog
// closes from its button, its backdrop or Escape. Once Demo.tsx has hydrated
// (it marks the link live) this steps aside.
function film(films: Films, start: typeof startFilm) {
  const open = (link: HTMLElement) => !link.dataset.live;
  addEventListener("click", (e: MouseEvent) => {
    const t = e.target as Element;
    const link = t.closest?.<HTMLAnchorElement>('a[aria-haspopup="dialog"][href^="/lp-v0/demo"]');
    const dialog = (link ? link.nextElementSibling : t.closest?.("dialog")) as HTMLDialogElement | null;
    if (!dialog || dialog.tagName !== "DIALOG") return;
    const host = (dialog.previousElementSibling as HTMLElement | null);
    if (!host || !open(host)) return;
    const video = dialog.querySelector("video")!;
    if (link) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      const phone = matchMedia("(max-width: 650px)").matches;
      dialog.dataset.phone = String(phone);
      dialog.showModal();
      const frame = video.parentElement!;
      if (video.readyState < 3) frame.setAttribute("data-waiting", "");
      video.addEventListener("playing", () => frame.removeAttribute("data-waiting"), { once: true });
      dialog.addEventListener("close", () => { video.pause(); frame.removeAttribute("data-waiting"); }, { once: true });
      start(video, films, phone).catch(() => frame.removeAttribute("data-waiting"));
    } else if (t === dialog || t.closest('button[aria-label="Close demo"]')) dialog.close();
    else if (t === video) { if (video.paused) video.play().catch(() => {}); else video.pause(); }
  }, true);
}

export const penScript = `(${pen.toString()})(${JSON.stringify(draftKey)});(${film.toString()})(${JSON.stringify(films)},${startFilm.toString()})`;
export const firstScript = `(${first.toString()})()`;
