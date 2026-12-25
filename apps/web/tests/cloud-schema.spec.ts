import { test, expect } from "@playwright/test";
import { manuscript } from "../convex/manuscript";

test("cloud validation uses the writing editor's node, mark and attribute definitions", async ({ page }) => {
  await page.goto("/playground?start=blank");
  const actual = await page
    .locator(".ProseMirror")
    .first()
    .evaluate((el) => {
      const { schema } = (el as HTMLElement & { editor: import("@tiptap/core").Editor }).editor;
      const keys = [
        "content",
        "marks",
        "group",
        "inline",
        "atom",
        "attrs",
        "code",
        "whitespace",
        "inclusive",
        "excludes",
        "isolating",
        "defining",
      ];
      const serialize = (types: Record<string, { spec: object }>) =>
        Object.fromEntries(
          Object.entries(types).map(([name, type]) => [
            name,
            Object.fromEntries(Object.entries(type.spec).filter(([key]) => keys.includes(key))),
          ]),
        );
      return JSON.stringify({ nodes: serialize(schema.nodes), marks: serialize(schema.marks) });
    });
  const specs = (types: Record<string, { spec: object }>) =>
    Object.fromEntries(Object.entries(types).map(([name, type]) => [name, type.spec]));
  expect(JSON.parse(actual)).toEqual({ nodes: specs(manuscript.nodes), marks: specs(manuscript.marks) });
});
