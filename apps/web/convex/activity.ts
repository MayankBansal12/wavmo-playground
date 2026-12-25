import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { authorize } from "./documents";
import { query, mutation } from "./_generated/server";

export const timeline = query({
  args: { id: v.id("documents"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { id, paginationOpts }) => {
    const { user } = await authorize(ctx, id, "write");
    const result = await ctx.db
      .query("editGroups")
      .withIndex("byDocument", (q) => q.eq("document", id))
      .order("desc")
      .paginate({ ...paginationOpts, numItems: Math.min(100, paginationOpts.numItems) });
    const page = await Promise.all(
      result.page.map(async ({ _id, author, start, version, time }) => {
        const profile = await ctx.db
          .query("profiles")
          .withIndex("bySubject", (q) => q.eq("subject", author))
          .unique();
        return {
          id: _id,
          start,
          version,
          time,
          mine: user === author,
          writer: profile?._id ?? _id,
          name: profile?.name || "Writer",
        };
      }),
    );
    return { ...result, page };
  },
});

// Read immutable batches in descending order. A collaborator can keep editing
// while an older range is being loaded without shifting any page boundaries.
export const changes = query({
  args: { id: v.id("documents"), after: v.number(), through: v.number() },
  handler: async (ctx, { id, after, through }) => {
    await authorize(ctx, id, "write");
    const rows = ctx.db
      .query("reverseEdits")
      .withIndex("byDocument", (q) => q.eq("document", id).gt("version", after).lte("version", through))
      .order("desc");
    const page = [];
    let size = 0;
    for await (const { start, version, group, undo } of rows) {
      page.push({ start, version, group, undo });
      size += undo.length;
      if (page.length >= 128 || size >= 180000) break;
    }
    return page;
  },
});

// Pre-tracking snapshots have no reliable author information.
export const history = query({
  args: { id: v.id("documents") },
  handler: async (ctx, { id }) => {
    await authorize(ctx, id, "write");
    const rows = await ctx.db
      .query("revisions")
      .withIndex("byDocument", (q) => q.eq("document", id))
      .order("desc")
      .take(20);
    return rows.map((r) => ({ id: r._id, title: r.title, time: r._creationTime, version: r.version }));
  },
});
export const version = mutation({
  args: { revision: v.id("revisions") },
  handler: async (ctx, { revision }) => {
    const row = await ctx.db.get(revision);
    if (!row) throw new ConvexError("Version unavailable.");
    await authorize(ctx, row.document, "write");
    const file = await ctx.storage.get(row.storage);
    return file?.text();
  },
});

export const discussion = query({
  args: { id: v.id("documents") },
  handler: async (ctx, { id }) => {
    await authorize(ctx, id, "read");
    const rows = await ctx.db
      .query("comments")
      .withIndex("byDocument", (q) => q.eq("document", id))
      .collect();
    const authors = new Map(
      await Promise.all(
        [...new Set(rows.map((row) => row.author))].map(async (subject) => {
          const profile = await ctx.db
            .query("profiles")
            .withIndex("bySubject", (q) => q.eq("subject", subject))
            .unique();
          return [subject, profile] as const;
        }),
      ),
    );
    return rows.map(({ author, ...rest }) => ({
      ...rest,
      name: authors.get(author)?.name || rest.name,
      avatar: authors.get(author)?.avatar,
    }));
  },
});
export const comment = mutation({
  args: { id: v.id("documents"), quote: v.string(), body: v.string(), parent: v.optional(v.id("comments")) },
  handler: async (ctx, { id, body, quote, parent }) => {
    const { user } = await authorize(ctx, id, "comment");
    if (!body.trim() || body.length > 2000 || quote.length > 300)
      throw new ConvexError("Check comment length.");
    if (parent) {
      const root = await ctx.db.get(parent);
      if (!root || root.document !== id || root.parent || root.resolved)
        throw new ConvexError("Discussion closed.");
    }
    const profile = await ctx.db
      .query("profiles")
      .withIndex("bySubject", (q) => q.eq("subject", user))
      .unique();
    await ctx.db.insert("comments", {
      document: id,
      author: user,
      name: profile?.name || "Writer",
      quote,
      body: body.trim(),
      parent,
      resolved: false,
    });
  },
});
export const resolve = mutation({
  args: { id: v.id("comments"), resolved: v.boolean() },
  handler: async (ctx, { id, resolved }) => {
    const row = await ctx.db.get(id);
    if (!row || row.parent) throw new ConvexError("Discussion missing.");
    await authorize(ctx, row.document, "comment");
    await ctx.db.patch(id, { resolved });
  },
});
