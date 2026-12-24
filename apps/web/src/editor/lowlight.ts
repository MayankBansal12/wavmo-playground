import { common, createLowlight } from "lowlight";

export const lowlight = createLowlight(common);
export const languages = ["plaintext", ...lowlight.listLanguages().filter((l) => l !== "plaintext").sort()];
