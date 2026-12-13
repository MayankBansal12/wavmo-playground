// Use the same licensed typefaces in the workspace, sandboxed previews and
// standalone downloads. The latter two cannot rely on the app's asset URLs.
import { cpSync, readFileSync, writeFileSync } from "node:fs";

const fonts = [
  ["DM Sans", "@fontsource-variable/dm-sans", "dm-sans-latin-wght-normal", "100 900"],
  ["Lora", "@fontsource-variable/lora", "lora-latin-wght-normal", "400 700"],
  ["IBM Plex Mono", "@fontsource/ibm-plex-mono", "ibm-plex-mono-latin-400-normal", "400"],
  ["Kalam", "@fontsource/kalam", "kalam-latin-400-normal", "400"],
];
const fontFaces = fonts.map(([family, pkg, file, weight]) => {
  const root = "node_modules/" + pkg;
  const data = readFileSync(root + "/files/" + file + ".woff2", "base64");
  const license = readFileSync(root + "/LICENSE", "utf8");
  return `/* ${license} */\n@font-face{font-family:"${family}";src:url("data:font/woff2;base64,${data}") format("woff2");font-weight:${weight};font-display:swap}`;
}).join("\n");
writeFileSync("src/editor/font-faces.json", JSON.stringify({ fontFaces }));
cpSync("node_modules/@excalidraw/excalidraw/dist/prod/fonts", "public/excalidraw-assets/fonts", { recursive: true });
