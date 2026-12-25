import { v } from "convex/values";
import { authorize } from "./documents";
import { query, mutation } from "./_generated/server";

export const update = mutation({
  args: { id: v.id("documents"), head: v.number(), anchor: v.number() },
  handler: async (ctx, { id, head, anchor }) => {
    const { user } = await authorize(ctx, id, "read");
    const profile = await ctx.db
      .query("profiles")
      .withIndex("bySubject", (q) => q.eq("subject", user))
      .unique();
    const existing = await ctx.db
      .query("presence")
      .withIndex("byDocument", (q) => q.eq("document", id).eq("subject", user))
      .unique();
    const data = { avatar: profile?.avatar, head, anchor, time: Date.now(), name: profile?.name || "Writer" };
    if (existing) await ctx.db.patch(existing._id, data);
    else await ctx.db.insert("presence", { document: id, subject: user, ...data });
  },
});

export const peers = query({
  args: { id: v.id("documents") },
  handler: async (ctx, { id }) => {
    const { user } = await authorize(ctx, id, "read");
    const rows = await ctx.db
      .query("presence")
      .withIndex("byDocument", (q) => q.eq("document", id))
      .collect();
    return rows
      .filter((row) => row.subject !== user && row.time > Date.now() - 35000)
      .map(({ _id, name, avatar, head, anchor, time }) => ({ key: _id, name, avatar, head, anchor, time }));
  },
});
