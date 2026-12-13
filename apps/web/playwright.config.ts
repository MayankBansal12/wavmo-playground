import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  use: {
    baseURL: process.env.BASE_URL ?? "http://127.0.0.1:3001",
    channel: "chrome",
    viewport: { width: 1280, height: 860 },
  },
});
