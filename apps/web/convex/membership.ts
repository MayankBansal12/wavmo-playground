import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

export async function personal(ctx: MutationCtx, subject: string) {
  const existing = await ctx.db
    .query("spaces")
    .withIndex("byOwner", (q) => q.eq("owner", subject).eq("personal", true))
    .unique();
  if (existing) return existing._id;
  const space = await ctx.db.insert("spaces", { owner: subject, name: "Personal", personal: true });
  await ctx.db.insert("members", { space, subject, accepted: true });
  return space;
}
export async function member(ctx: QueryCtx, subject: string, space: Id<"spaces">) {
  const membership = await ctx.db
    .query("members")
    .withIndex("bySubject", (q) => q.eq("subject", subject).eq("space", space))
    .first();
  return membership?.accepted === true;
}

export async function removeMember(ctx: MutationCtx, existing: Doc<"members">) {
  if (existing.accepted && existing.subject) {
    // The departing writer owns their documents. End workspace access
    // and keep only grants they explicitly made outside the workspace.
    const subject = existing.subject;
    const space = existing.space;
    const home = await personal(ctx, subject);
    const docs = await ctx.db
      .query("documents")
      .withIndex("byOwnerSpace", (q) => q.eq("owner", subject).eq("space", space))
      .collect();
    for (const doc of docs) await ctx.db.patch(doc._id, { space: home, team: undefined });
  }
  await ctx.db.delete(existing._id);
}
