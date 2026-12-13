import type { JSONContent } from "@tiptap/core";

export type Crop = { x: number; y: number; w: number; h: number; ratio: number };
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export function readCrop(input: unknown): Crop | null {
  let value = input;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const { x, y, w, h, ratio } = value as Crop;
  if (
    ![x, y, w, h, ratio].every(Number.isFinite) ||
    x < 0 ||
    y < 0 ||
    w <= 0 ||
    h <= 0 ||
    x + w > 1.00001 ||
    y + h > 1.00001 ||
    ratio <= 0
  )
    return null;
  return { x, y, w, h, ratio };
}

// Fit a frame within the original crop. Always work from the same source
// so shortening, then lengthening a picture can recover hidden content.
export function frameAtHeight(base: Crop, width: number, height: number): Crop {
  const target = width / height;
  const w = Math.min(base.w, (base.h * target) / base.ratio);
  const h = Math.min(base.h, (base.w * base.ratio) / target);
  return { x: base.x + (base.w - w) / 2, y: base.y + (base.h - h) / 2, w, h, ratio: base.ratio };
}

export function pictureLayout(size: unknown, align: unknown, crop: Crop | null) {
  const width = Number(size) > 0 ? clamp(Number(size), 10, 100) + "%" : undefined;
  const marginInline = align === "left" ? "0 auto" : align === "right" ? "auto 0" : "auto";
  const aspectRatio = crop ? String((crop.ratio * crop.w) / crop.h) : undefined;
  return { width, marginInline, aspectRatio };
}

export function pictureOffset({ x, y, w, h }: Crop) {
  return { left: (-100 * x) / w + "%", top: (-100 * y) / h + "%", width: 100 / w + "%", height: 100 / h + "%" };
}

// Only exported copies get flattened. CSS clipping would still ship all the
// hidden pixels of a cropped screenshot in the downloaded HTML.
export async function prepareImagesForDownload(node: JSONContent): Promise<JSONContent> {
  const crop = node.type === "image" && readCrop(node.attrs?.crop);
  if (crop) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    if (!node.attrs?.src) throw new Error("Missing image source");
    image.src = node.attrs.src;
    await image.decode();
    const w = image.naturalWidth;
    const h = image.naturalHeight;
    const width = w * crop.w;
    const height = h * crop.h;
    const scale = Math.min(1, 4096 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(image, w * crop.x, h * crop.y, width, height, 0, 0, canvas.width, canvas.height);
    return {
      ...node,
      attrs: {
        ...node.attrs,
        crop: null,
        heightBase: null,
        ratio: canvas.width / canvas.height,
        src: canvas.toDataURL(),
      },
    };
  }
  if (!node.content) return node;
  const content = [];
  for (const child of node.content) content.push(await prepareImagesForDownload(child));
  return { ...node, content };
}
