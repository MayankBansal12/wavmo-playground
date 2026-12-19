import { fontFaces } from "@/editor/fonts";

// The editor's sandbox cannot inherit font faces from its parent.
const mono = fontFaces.split("@font-face").find(face => face.startsWith('{font-family:"IBM Plex Mono"'));

const styles = `* { box-sizing: border-box; }
body { background: #1d2033; color: #f4f1ec; font: 13px/20px "IBM Plex Mono", monospace; padding: 20px 0 10px; margin: 0; }
svg { display: block; width: 90%; max-height:198px; height: auto; margin: auto; }
label { display: flex; align-items: center; gap: 18px; height: 82px; margin: 12px 6% 0; border-top: 1px solid #50526a; padding-top: 16px; }
label > span, output { color: #c7c5c2; }
output { display: grid; grid-template-columns: auto auto; align-items: baseline; gap: 0 6px; font-size: 14px; font-variant-numeric: tabular-nums; white-space: nowrap; }
output small { grid-column: 1/-1; text-align: right; font: 12px/18px "IBM Plex Mono", monospace; }
output span { color: #ffd77a; font: 38px/44px "IBM Plex Mono", monospace; position: relative; display: inline-block; width: 5ch; height: 44px; clip-path: inset(0); text-align: right; vertical-align: baseline; overflow: hidden; }
output b { position: absolute; top: 0; width: 1ch; height: 44px; font: inherit; overflow: hidden; background: #1d2033; clip-path: inset(5px 0); }
output i { display: block; font: inherit; transform-origin: 50% 77%; }
input { touch-action: pan-y; appearance: none; min-width: 0; flex: 1; height: 40px; margin: 0; background: linear-gradient(to right, #f2a71b var(--at), #535572 var(--at)) center/100% 3px no-repeat; cursor: pointer; }
input:focus-visible { outline: 2px solid #f2a71b; outline-offset: 2px; border-radius: 12px; }
input::-webkit-slider-thumb { appearance: none; width: 18px; height: 18px; border-radius: 50%; background: #ffd77a; box-shadow: 0 0 16px #f2a71b66; cursor: grab; }
input::-moz-range-thumb { width: 18px; height: 18px; border: none; border-radius: 50%; background: #ffd77a; box-shadow: 0 0 16px #f2a71b66; cursor: grab; }
@media (max-width: 450px) {
  label { display: grid; height: 114px; grid-template-columns: 1fr auto; gap: 0; padding-top: 12px; }
  output span { font-size: 32px; }
  input { grid-area: 2/1/3/3; width: 100%; }
}
#hint { display:block; height:20px; text-align:center; font:12px/20px "IBM Plex Mono", monospace; color:#fde6a8; }
#hint[hidden] {visibility:hidden}
`;

export const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -12 636 338" fill="none" stroke="#e5e1da" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A desk lamp, open notebook and laptop viewed from the side">
  <defs>
    <linearGradient id="light" x2="0" y2="1">
      <stop stop-color="#f2a71b" stop-opacity=".96"/>
      <stop offset="1" stop-color="#f2a71b" stop-opacity=".15"/>
    </linearGradient>
  </defs>
  <path d="M12 298H624M18 307H618" />
  <path id="cone" d="M122 78.75L78 282h144L178 78.75Z" fill="url(#light)" stroke="none"/>
  <ellipse id="pool" cx="150" cy="294" ry="6" rx="74" fill="#f2a71b" stroke="none"/>
  <path d="M82 286H218V297H82ZM82 286Q120 271 150 286Q180 271 218 286M150 286V297" fill="#1d2033"/>
  <path d="M251 287H384L412 165Q414 158 407 160L377 287M251 287Q252 296 264 297H378L384 287" fill="#1d2033"/>
  <path d="M307 287Q310 292 323 292T341 287" stroke-width="2"/>
  <g id="glare" style="display:none">
    <path d="M378 196l-21 -13M371 211l-34 -5M369 226l-22 7" stroke-width="2"/>
    <text x="337" y="173" font-size="20" text-anchor="end" fill="#f2a71b" stroke="none">glare</text>
  </g>
  <path d="M512 297Q512 285 523 285H581Q592 285 592 297Z" fill="#2b3050"/>
  <path id="arm" d="M552 285L410 56L150 46.75" stroke-width="6"/>
  <circle id="joint" cx="410" cy="56" r="8" fill="#1d2033"/>
  <g id="lamp" transform="translate(150 78.75)">
    <path d="M-32 0L-13 -32H13L32 0Z" fill="#1d2033"/>
    <path d="M-24 -4H24" stroke="#ffd77a" stroke-width="2"/>
  </g>
</svg>`;

const controls = (position: number, lux = "") => `<label><span>Lamp</span>
  <input aria-label="Lamp" type="range" min="0" max="100" value="${position}" style="--at:${position}%" />
  <output><small>Light on the page: </small><span>${lux}</span> lux</output>
</label>`;

export const model = `
<style>
@font-face${mono}
${styles}
</style>
${drawing}
${controls(0)}
<small id="hint" hidden>drag the lamp ↔</small>
<script>
const slider = document.querySelector('input')
const get = id => document.getElementById(id)
const meter = document.querySelector('output span')
const value = meter.appendChild(document.createTextNode(''))
// Skiper UI 37 by @gurvinder-singh02, adapted to the sandbox. The same
// eased position drives the real slider, geometry and rolling place values.
const reels = [1,10,100,1000].map((place, i) => {
  const slot = meter.appendChild(document.createElement('b'))
  slot.setAttribute('aria-hidden', 'true')
  slot.style.right = (i === 3 ? 4 : i) + 'ch'
  const reel = slot.appendChild(document.createElement('i'))
  return {place, slot, reel}
})
const format = new Intl.NumberFormat('en-US')
function draw(t, rolling = false, direct = false) {
  const d = .60 - .25 * t
  const theta = (1 - t) * 50 * Math.PI / 180
  const exact = 147 * Math.cos(theta) / (d * d)
  const lux = Math.round(exact)
  const x = 150 + d * Math.sin(theta) * 575
  const y = 280 - d * Math.cos(theta) * 575
  const target = 150 + (1 - t) * 241
  const end = 282 - Math.max(0, (x - 377) / 38) * 63
  const tilt = Math.atan2(x - target, end - y)
  const neckX = x + 32 * Math.sin(tilt)
  const neckY = y - 32 * Math.cos(tilt)
  const jointX = 575 - 165 * t
  const jointY = 126 - 70 * t
  get('arm').setAttribute('d', 'M552 285 L'+jointX+' '+jointY+' L'+neckX+' '+neckY)
  get('joint').setAttribute('cx', jointX)
  get('joint').setAttribute('cy', jointY)
  get('lamp').setAttribute('transform', 'translate('+x+' '+y+') rotate('+tilt*180/Math.PI+')')
  get('cone').setAttribute('d', 'M'+(x-28)+' '+(y-28*Math.sin(tilt))+' L'+(target-72)+' '+end+' h144 L'+(x+28)+' '+(y+28*Math.sin(tilt))+'Z')
  get('pool').setAttribute('cx', target)
  const glare = Math.min(1, Math.max(0, (x - 384) / 30))
  get('glare').style.opacity = glare
  get('glare').style.display = glare ? '' : 'none'
  slider.style.setProperty('--at', t * 100 + '%')
  if (direct) get('hint').hidden = true
  value.data = format.format(lux)
  for (const {place, slot, reel} of reels) {
    slot.hidden = !rolling || lux < place
    if (slot.hidden) continue
    // Turn the face around its baseline. Show one whole numeral even
    // when several place values change during the same display frame.
    const phase = ((exact + .5) % place) / place
    const edge = Math.min(1, Math.min(phase,1-phase) * 4)
    const angle = (phase < .5 ? -1 : 1) * 32 * (1-edge)
    reel.textContent = Math.floor(lux / place) % 10
    reel.style.transform = 'perspective(150px) rotateX(' + angle + 'deg)'
  }
  slider.setAttribute('aria-valuetext', (t === 0 ? 'Behind the screen, ' : t === 1 ? 'Over the page, ' : '') + lux + ' lux')
}
let held = false
function demo(event) {
  const t = event.data?.lampPosition
  if (event.source !== parent || !Number.isFinite(t) || t < 0 || t > 1) return
  if (held && !event.data.release) return
  held = false
  slider.value = 100 * t
  draw(t, t > 0 && t < 1)
  get('hint').hidden = !event.data.offer
}
addEventListener('message', demo)
function take() {
  held = true
  get('hint').hidden = true
  parent.postMessage({lampDrag:true, position:slider.value/100}, '*')
}
slider.addEventListener('pointerdown', take)
slider.addEventListener('input', () => {
  take()
  draw(slider.value / 100, false, true)
})
draw(0)
parent.postMessage({lampReady:true}, '*')
</script>`;
