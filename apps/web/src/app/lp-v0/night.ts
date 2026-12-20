// The footer's night sky, re-printed as an ordered dither in our palette.
// One small canvas (a cell is 3 CSS px), scaled up with pixelated rendering,
// masked to the sky so the curled sheet and the lamplit ground stay painted.

// Night indigo through violet and rose to marigold and cream. Neighbouring
// stops are close, so the dither reads as print texture, not as noise.
const ramp = ["#0c0e24", "#14163a", "#1d204e", "#272a66", "#352f68", "#463a70", "#5d4677", "#7b5079", "#a35a6c", "#cd6a5c", "#ec8a4c", "#f2a71b", "#ffd77a", "#fbf6ea"]
  .map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + .5) / 16);

// Each ramp segment as start point, direction and squared length.
const segments = ramp.slice(1).map((q, i) => {
  const p = ramp[i], d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  return [p[0], p[1], p[2], d[0], d[1], d[2], d[0] ** 2 + d[1] ** 2 + d[2] ** 2];
});

// Position along the ramp (in stops) of the nearest point to a colour.
function along(r: number, g: number, b: number) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < segments.length; i++) {
    const [pr, pg, pb, dr, dg, db, len] = segments[i];
    const t = Math.max(0, Math.min(1, ((r - pr) * dr + (g - pg) * dg + (b - pb) * db) / len));
    const dist = (r - pr - t * dr) ** 2 + (g - pg - t * dg) ** 2 + (b - pb - t * db) ** 2;
    if (dist < bestD) { bestD = dist; best = i + t; }
  }
  return best;
}

export type Sky = { draw(time: number): void; cols: number; rows: number };

// Decoded off the main thread, so drawing it later costs no decode.
async function load(src: string) {
  return createImageBitmap(await (await fetch(src)).blob());
}

// Hand the main thread back between steps: building the sky happens while
// the visitor scrolls towards it, so no step may hold a frame.
const breathe = () => new Promise(resolve => setTimeout(resolve, 0));

// The sky's outline is baked into the canvas alpha (per cell coverage), so
// the canvas needs no CSS mask and repaints as a plain texture.
export async function makeSky(canvas: HTMLCanvasElement, source: string, outline: string, cell = 3): Promise<Sky> {
  const [image, mask] = await Promise.all([load(source), load(outline)]);
  const box = canvas.getBoundingClientRect();
  const cols = Math.round(box.width / cell), rows = Math.round(box.height / cell);
  canvas.width = cols; canvas.height = rows;
  // A CPU-backed canvas: it is only ever written with putImageData, and the
  // small texture uploads cheaply, without setting up a GPU canvas.
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  // Read the source and the outline on a scratch canvas; the visible one is
  // only ever written to.
  const scratch = document.createElement("canvas");
  scratch.width = cols; scratch.height = rows;
  const read = scratch.getContext("2d", { willReadFrequently: true })!;
  read.imageSmoothingQuality = "high";
  read.drawImage(image, 0, 0, cols, rows);
  const pixels = read.getImageData(0, 0, cols, rows).data;
  read.clearRect(0, 0, cols, rows);
  read.drawImage(mask, 0, 0, cols, rows);
  const cover = read.getImageData(0, 0, cols, rows).data;
  image.close(); mask.close();
  const level = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    if (y % 48 === 47) await breathe();
    for (let i = y * cols; i < (y + 1) * cols; i++) level[i] = along(pixels[4 * i], pixels[4 * i + 1], pixels[4 * i + 2]);
  }
  await breathe();

  // Stars: single cells in the dark upper sky, clear of the wordmark column.
  let seed = 20261219;
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const stars: { i: number; base: number; period: number; phase: number }[] = [];
  const count = Math.round(cols * rows / 1500);
  for (let n = 0; stars.length < count && n < count * 20; n++) {
    const x = Math.floor(rand() * cols), y = Math.floor((.12 + rand() * .5) * rows);
    if (Math.abs(x / cols - .5) < .19 || level[y * cols + x] > 4.2 || cover[4 * (y * cols + x) + 3] < 255) continue;
    stars.push({ i: y * cols + x, base: .55 + .45 * rand(), period: 5000 + rand() * 6000, phase: rand() * 6.283 });
  }

  // Most cells never flip: the drifting threshold moves by at most ±DRIFT,
  // so only cells that close to their Bayer threshold are redrawn each frame.
  const DRIFT = .085;
  const frame = g.createImageData(cols, rows);
  const out = new Uint32Array(frame.data.buffer);
  const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  // Colours without alpha; each cell ORs in its own coverage.
  const packed = ramp.map(([r, gg, b]) => little ? (b << 16 | gg << 8 | r) >>> 0 : (r << 24 | gg << 16 | b << 8) >>> 0);
  const alpha = new Uint32Array(cols * rows);
  for (let i = 0; i < alpha.length; i++) alpha[i] = little ? cover[4 * i + 3] << 24 >>> 0 : cover[4 * i + 3];
  const top = ramp.length - 1;
  const cells: number[] = [], lows: number[] = [], gaps: number[] = [], waves: number[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x, k = level[i], low = Math.min(top - 1, k | 0);
    const gap = k - low - bayer[(y & 3) * 4 + (x & 3)];
    out[i] = (packed[gap > 0 ? low + 1 : low] | alpha[i]) >>> 0;
    if (alpha[i] && Math.abs(gap) <= DRIFT) { cells.push(i); lows.push(low); gaps.push(gap); waves.push(x * .043 + y * .087); }
  }
  await breathe();
  const live = Int32Array.from(cells), liveLow = Int32Array.from(lows);
  const liveGap = Float32Array.from(gaps), liveWave = Float32Array.from(waves);
  return {
    cols, rows,
    draw(time: number) {
      // The threshold drifts in a slow travelling wave (20 s), so the print
      // shimmers in place instead of moving.
      const phase = time / 20000 * 6.2832;
      for (let n = 0; n < live.length; n++) {
        const i = live[n];
        out[i] = packed[liveGap[n] > DRIFT * Math.sin(phase + liveWave[n]) ? liveLow[n] + 1 : liveLow[n]] | alpha[i];
      }
      for (const s of stars) {
        const v = s.base * (.5 + .5 * Math.sin(time / s.period * 6.2832 + s.phase));
        const x = s.i % cols, y = (s.i / cols) | 0;
        out[s.i] = packed[v > bayer[(y & 3) * 4 + (x & 3)] * .9 ? top : v > .2 ? 6 : 4] | alpha[s.i];
      }
      g.putImageData(frame, 0, 0);
    },
  };
}
