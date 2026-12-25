import { ConvexError, v } from "convex/values";
import { ReplaceStep, Step, Transform } from "@tiptap/pm/transform";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { authorize } from "./documents";
import { components } from "./_generated/api";
import { manuscript } from "./manuscript";

const lib = components.prosemirrorSync.lib;

// A viewer only receives the current manuscript. Even the deltas *since* the
// last stored snapshot can contain private passages that have been deleted.
async function current(ctx: QueryCtx, id: string, latest: number) {
  const snapshot = await ctx.runQuery(lib.getSnapshot, { id });
  if (snapshot.content === null) throw new ConvexError("Document unavailable.");
  const tr = new Transform(manuscript.nodeFromJSON(JSON.parse(snapshot.content)));
  let version = snapshot.version;
  while (version < latest) {
    const page = await ctx.runQuery(lib.getSteps, { id, version });
    if (page.version <= version || page.version > latest) throw new ConvexError("Missing document changes.");
    for (const step of page.steps) tr.step(Step.fromJSON(manuscript, JSON.parse(step)));
    version = page.version;
  }
  return { tr, base: snapshot.version };
}

export const latestVersion = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    await authorize(ctx, id, "read");
    return ctx.runQuery(lib.latestVersion, { id });
  },
});

export const getSnapshot = query({
  args: { id: v.string(), version: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { permission } = await authorize(ctx, args.id, "read");
    if (args.version !== undefined) {
      if (permission === "viewer" || permission === "commenter")
        throw new ConvexError("History is only available to editors.");
      return ctx.runQuery(lib.getSnapshot, args);
    }
    const version = await ctx.runQuery(lib.latestVersion, { id: args.id });
    if (!version) throw new ConvexError("Document unavailable.");
    const { tr } = await current(ctx, args.id, version);
    return { version, content: JSON.stringify(tr.doc.toJSON()) };
  },
});

export const getSteps = query({
  args: { id: v.string(), version: v.number() },
  handler: async (ctx, args) => {
    await authorize(ctx, args.id, "write");
    return ctx.runQuery(lib.getSteps, args);
  },
});

// Invert against the exact pre-step document, including deleted text, marks,
// and embedded nodes. Some legal steps (e.g. adding an overlapping mark)
// have a lossy inverse. Verify the round trip before storing it.
function reverseBatch(tr: Transform, offset: number) {
  const before = tr.docs[offset];
  const undo: Step[] = [];
  let doc = tr.doc;
  try {
    for (let i = tr.steps.length - 1; i >= offset; i--) {
      const inverse = tr.steps[i].invert(tr.docs[i]);
      const result = inverse.apply(doc);
      if (!result.doc) break;
      doc = result.doc;
      undo.push(inverse);
    }
    if (doc.eq(before)) {
      const encoded = JSON.stringify(undo.map((step) => step.toJSON()));
      if (new TextEncoder().encode(encoded).length <= 970000) return encoded;
    }
  } catch {
    // Fall through to an exact content replacement for unusual transforms.
  }
  // Keep the smallest differing slice even when marks overlap.
  const start = before.content.findDiffStart(tr.doc.content);
  const end = before.content.findDiffEnd(tr.doc.content);
  if (start !== null && end) {
    const overlap = Math.max(0, start - Math.min(end.a, end.b));
    const patch = new ReplaceStep(start, end.b + overlap, before.slice(start, end.a + overlap));
    if (patch.apply(tr.doc).doc?.eq(before)) return JSON.stringify([patch.toJSON()]);
  }
  return JSON.stringify([new ReplaceStep(0, tr.doc.content.size, before.slice(0)).toJSON()]);
}

async function recordEdits(
  ctx: MutationCtx,
  document: Id<"documents">,
  author: string,
  start: number,
  tr: Transform,
  offset: number,
) {
  const prior = await ctx.db
    .query("editGroups")
    .withIndex("byDocument", (q) => q.eq("document", document))
    .order("desc")
    .first();
  const time = Date.now();
  const version = start + tr.steps.length - offset;
  // A restore or full-document replacement deserves its own timeline entry.
  const replacement = tr.steps
    .slice(offset)
    .some(
      (step, i) =>
        step instanceof ReplaceStep && step.from === 0 && step.to === tr.docs[offset + i].content.size,
    );
  let group: Id<"editGroups">;
  if (
    prior &&
    prior.author === author &&
    prior.version === start &&
    time - prior._creationTime < 120000 &&
    !replacement &&
    !prior.replacement
  ) {
    group = prior._id;
    await ctx.db.patch(group, { version, time });
  } else {
    group = await ctx.db.insert("editGroups", { document, author, start, version, time, replacement });
  }
  await ctx.db.insert("reverseEdits", { document, group, start, version, undo: reverseBatch(tr, offset) });
}

export const submitSteps = mutation({
  args: {
    id: v.string(),
    version: v.number(),
    clientId: v.union(v.number(), v.string()),
    steps: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const { id, version, steps } = args;
    const { doc, user } = await authorize(ctx, id, "write");
    const latest = await ctx.runQuery(lib.latestVersion, { id });
    if (!latest || !Number.isSafeInteger(version) || version < 1 || version > latest || !steps.length)
      throw new ConvexError("Invalid document version.");
    // A stale writer receives the intervening steps and rebases locally.
    if (version < latest) return ctx.runMutation(lib.submitSteps, args);
    const { tr, base } = await current(ctx, id, latest);
    const offset = tr.steps.length;
    for (const step of steps) tr.step(Step.fromJSON(manuscript, JSON.parse(step)));
    tr.doc.check();
    const content = JSON.stringify(tr.doc.toJSON());
    const size = new TextEncoder().encode(content).length;
    if (size > 950000) throw new ConvexError("Document too large. Move part to a new document.");
    const result = await ctx.runMutation(lib.submitSteps, args);
    if (result.status !== "synced") return result;
    await recordEdits(ctx, doc._id, user, version, tr, offset);
    const next = version + steps.length;
    // Bound replay cost even during continuous typing or a hard tab close.
    if (next - base >= 32 || size > 300000)
      await ctx.runMutation(lib.submitSnapshot, { id, version: next, content, pruneSnapshots: true });
    const automatic = tr.doc.firstChild?.textContent.trim().slice(0, 72) || "";
    const preview = tr.doc
      .textBetween(0, Math.min(tr.doc.content.size, 460), "\n", (node) => node.attrs.latex || "")
      .slice(0, 320);
    if (doc.automatic !== automatic || doc.preview !== preview || Date.now() - doc.updated > 15000)
      await ctx.db.patch(doc._id, { automatic, preview, updated: Date.now() });
    return result;
  },
});

// The client's idle notification is a hint. Checkpoint only the server's
// reconstruction, never a client-provided replacement for accepted edits.
export const submitSnapshot = mutation({
  args: { id: v.string(), version: v.number(), content: v.string() },
  handler: async (ctx, { id, version, content }) => {
    await authorize(ctx, id, "write");
    const latest = await ctx.runQuery(lib.latestVersion, { id });
    if (!latest || version > latest || version < 1 || !Number.isSafeInteger(version))
      throw new ConvexError("Invalid snapshot version.");
    if (version !== latest || version === 1) return null;
    const { tr, base } = await current(ctx, id, latest);
    if (!tr.doc.eq(manuscript.nodeFromJSON(JSON.parse(content))))
      throw new ConvexError("Snapshot does not match saved edits.");
    const saved = JSON.stringify(tr.doc.toJSON());
    if (base < version)
      await ctx.runMutation(lib.submitSnapshot, { id, version, content: saved, pruneSnapshots: true });
    return null;
  },
});
