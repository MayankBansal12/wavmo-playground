// Round 10 · the demo film on slow connections. One function, used by the
// hydrated Demo (Demo.tsx) and, as source text, by the page's early handler
// (pen.ts), so both choose the same file the same way.
//
// - The phone gets its square film, wider screens the landscape one.
// - On a connection that says it is slow (Save-Data, or an effective type of
//   3G or less) the small encodes play: about 1 Mbps at 720p, 500 kbps for
//   the phone's square.
// - Returns play()'s promise, which rejects if the browser refuses to play.
// - Without that hint, or with a wrong one: if the film still can't play on
//   4 s after it was asked to, it changes to the small file at the same moment.

import { asset } from "./assets";

export type Films = { wide: string; wideLow: string; phone: string; phoneLow: string; poster: string; posterPhone: string };

export const films: Films = {
  wide: asset("demo.mp4"), wideLow: asset("demo-low.mp4"),
  phone: asset("demo-phone.mp4"), phoneLow: asset("demo-phone-low.mp4"),
  poster: asset("poster.jpg"), posterPhone: asset("poster-phone.jpg"),
};

export function startFilm(video: HTMLVideoElement, films: Films, phone: boolean) {
  const link = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  const low = video.dataset.low === "true" || !!(link && (link.saveData || /^(slow-2g|2g|3g)$/.test(link.effectiveType || "")));
  const pick = (small: boolean) => phone ? (small ? films.phoneLow : films.phone) : (small ? films.wideLow : films.wide);
  const src = pick(low);
  if (video.getAttribute("src") !== src) {
    video.poster = phone ? films.posterPhone : films.poster;
    video.dataset.low = String(low);
    video.src = src;
  }
  const playing = video.play();
  playing.catch(() => {});
  if (!low) setTimeout(() => {
    if (video.getAttribute("src") !== src || video.paused || video.readyState >= 3 || !video.closest("dialog")?.open) return;
    const at = video.currentTime;
    video.dataset.low = "true";
    video.src = pick(true);
    video.currentTime = at;
    video.play().catch(() => {});
  }, 4000);
  return playing;
}
