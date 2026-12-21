import manifest from "./assets.json";

/** The versioned URL of a public lp-v0 asset by its logical name (assets/version.mjs). */
export const asset = (name: string) => (manifest as Record<string, string>)[name] ?? "/lp-v0/" + name;
