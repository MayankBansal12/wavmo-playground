import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { removeMember } from "./membership";
import { identify } from "./users";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await identify(ctx);
    const rows = await ctx.db
      .query("members")
      .withIndex("bySubject", (q) => q.eq("subject", user))
      .collect();
    const result = [];
    for (const m of rows) {
      const space = await ctx.db.get(m.space);
      if (!space) continue;
      const owner = space.owner === user;
      const members =
        owner && !space.personal
          ? (
              await ctx.db
                .query("members")
                .withIndex("bySpace", (q) => q.eq("space", m.space))
                .collect()
            ).flatMap((item) => (item.email ? [{ email: item.email, accepted: item.accepted }] : []))
          : [];
      const inviter = m.accepted
        ? undefined
        : (
            await ctx.db
              .query("profiles")
              .withIndex("bySubject", (q) => q.eq("subject", space.owner))
              .unique()
          )?.name;
      result.push({
        inviter,
        id: m.space,
        name: space.name,
        personal: space.personal,
        owner,
        accepted: m.accepted,
        members,
      });
    }
    return result;
  },
});
export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const owner = await identify(ctx);
    const name = args.name.trim();
    if (!name || name.length > 56 || name.toLowerCase() === "personal")
      throw new ConvexError("Choose a different name.");
    const space = await ctx.db.insert("spaces", { owner, name, personal: false });
    await ctx.db.insert("members", { space, subject: owner, accepted: true });
    return space;
  },
});
export const invite = mutation({
  args: { space: v.id("spaces"), email: v.string(), remove: v.optional(v.boolean()) },
  handler: async (ctx, { space, email, remove }) => {
    const owner = await identify(ctx);
    const team = await ctx.db.get(space);
    if (!team || team.personal || team.owner !== owner)
      throw new ConvexError("Only the team owner can manage members.");
    const address = email.trim().toLowerCase();
    if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
      throw new ConvexError("Enter a valid email.");
    const existing = await ctx.db
      .query("members")
      .withIndex("bySpace", (q) => q.eq("space", space).eq("email", address))
      .unique();
    if (remove) {
      if (existing) await removeMember(ctx, existing);
      return;
    }
    if (existing) throw new ConvexError("This address has already been invited.");
    const profile = await ctx.db
      .query("profiles")
      .withIndex("byEmail", (q) => q.eq("email", address))
      .unique();
    if (profile?.subject === owner) throw new ConvexError("You already own this workspace.");
    await ctx.db.insert("members", { space, email: address, subject: profile?.subject, accepted: false });
  },
});
export const respond = mutation({
  args: { space: v.id("spaces"), accept: v.boolean() },
  handler: async (ctx, { space, accept }) => {
    const subject = await identify(ctx);
    const item = await ctx.db
      .query("members")
      .withIndex("bySubject", (q) => q.eq("subject", subject).eq("space", space))
      .unique();
    if (!item || item.accepted) throw new ConvexError("Invitation unavailable.");
    if (accept) await ctx.db.patch(item._id, { accepted: true });
    else await ctx.db.delete(item._id);
  },
});
