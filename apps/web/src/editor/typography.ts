import { Extension, Mark } from "@tiptap/core";

export const fonts = {
  Sans: '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  Serif: '"Lora", Georgia, "Times New Roman", serif',
  Mono: '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace',
  Hand: '"Kalam", cursive',
  Humanist: '"Trebuchet MS", "Gill Sans", sans-serif',
  Book: 'Palatino, "Palatino Linotype", "Book Antiqua", serif',
};
export const sizes = [10, 12, 14, 15, 16, 17, 18, 19, 20, 22, 24, 28, 32, 36, 42, 48, 56, 64, 72];
export const inks = {
  Blue: "light-dark(#2454b8,#9bbcff)", Green: "light-dark(#177454,#80dfb6)",
  Gold: "light-dark(#925508,#ffc87c)", Red: "light-dark(#b52840,#ffa6ac)",
  Violet: "light-dark(#7041ac,#ccaaff)", Gray: "light-dark(#63676e,#b4b9c3)",
};
export const highlights = {
  Yellow: "light-dark(#ffeb99,#655222)", Mint: "light-dark(#bcebd5,#265142)",
  Peach: "light-dark(#ffd5ad,#633c26)", Rose: "light-dark(#ffcbd7,#683146)",
  Lilac: "light-dark(#e3d5ff,#53376c)", Sky: "light-dark(#c9e6ff,#264664)",
};

const styles: Record<string, [string, Record<string, string>]> = {
  fontFamily: ["font-family", fonts],
  fontSize: ["font-size", Object.fromEntries(sizes.map(size => [size, size + "px"]))],
  ink: ["color", inks],
  highlight: ["background-color", highlights],
};

// Only known values can turn into CSS, including on paste and export.
export function textStyle(name: string, value: unknown) {
  if (!Object.hasOwn(styles, name)) return "";
  const [property, choices] = styles[name];
  const key = String(value);
  if (!Object.hasOwn(choices, key)) return "";
  return property + ":" + choices[key] + (name === "fontSize" ? ";line-height:1.25" : "");
}

// Separate marks preserve mixed sizes and highlights when changing just one attribute.
export const typography = Object.keys(styles).map(name => {
  const attr = "data-wavmo-" + name.toLowerCase();
  return Mark.create({
    name,
    addAttributes: () => ({ value: { default: null, rendered: false } }),
    parseHTML: () => [{
      tag: "span[" + attr + "]",
      getAttrs: (el: HTMLElement) => {
        const value = el.getAttribute(attr);
        return textStyle(name, value) ? { value } : false;
      },
    }],
    renderHTML: ({ mark }) => ["span", { [attr]: mark.attrs.value, style: textStyle(name, mark.attrs.value) }, 0],
  });
});

export const leading = ["1.2","1.4","1.5","1.7","2"];
export const lineSpacing = Extension.create({
  name:"lineSpacing",
  addGlobalAttributes:()=>[{
    types:["paragraph","heading"],
    attributes:{lineSpacing:{
      default:null,
      parseHTML:el=>leading.includes(el.style.lineHeight) ? el.style.lineHeight : null,
      renderHTML:attrs=>leading.includes(attrs.lineSpacing)?{style:"line-height:"+attrs.lineSpacing}:{},
    }},
  }],
});
