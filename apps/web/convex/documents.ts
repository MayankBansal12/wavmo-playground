import { ConvexError, v } from "convex/values";
import { ProsemirrorSync } from "@convex-dev/prosemirror-sync";
import { components } from "./_generated/api";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Id, Doc } from "./_generated/dataModel";
import { identify } from "./users";
import { member, personal } from "./membership";
import { scenes } from "../src/editor/examples";
import { manuscript } from "./manuscript";
import { role } from "./schema";

export const sync = new ProsemirrorSync(components.prosemirrorSync);

async function access(ctx: QueryCtx, doc: Doc<"documents">, user: string) {
  if (doc.owner === user) return "owner" as const;
  const grants = await ctx.db
    .query("grants")
    .withIndex("bySubject", (q) => q.eq("subject", user).eq("document", doc._id))
    .collect();
  const team = doc.team && doc.space && (await member(ctx, user, doc.space)) ? doc.team : undefined;
  if (team === "editor" || doc.link === "editor" || grants.some((g) => g.role === "editor"))
    return "editor" as const;
  if (team === "commenter" || doc.link === "commenter" || grants.some((g) => g.role === "commenter"))
    return "commenter" as const;
  return grants.length ? ("viewer" as const) : (team ?? doc.link);
}

export async function authorize(ctx: QueryCtx, key: string, level: "read" | "comment" | "write" | "owner") {
  const user = await identify(ctx);
  const id = ctx.db.normalizeId("documents", key);
  const doc = id && (await ctx.db.get(id));
  const permission = doc && (await access(ctx, doc, user));
  if (
    !permission ||
    !doc ||
    (level === "owner" && permission !== "owner") ||
    (level === "comment" && permission === "viewer") ||
    (level === "write" && permission !== "owner" && permission !== "editor")
  )
    throw new ConvexError("Access denied.");
  return { doc, user, permission };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await identify(ctx);
    const mine = await ctx.db
      .query("documents")
      .withIndex("byOwner", (q) => q.eq("owner", user))
      .collect();
    const shared = await ctx.db
      .query("grants")
      .withIndex("bySubject", (q) => q.eq("subject", user))
      .collect();
    const membership = await ctx.db
      .query("members")
      .withIndex("bySubject", (q) => q.eq("subject", user))
      .collect();
    const spaces = new Set(membership.filter((m) => m.accepted).map((m) => m.space));
    const docs = new Map(mine.map((d) => [d._id, d]));
    for (const grant of shared) {
      const doc = await ctx.db.get(grant.document);
      if (doc) docs.set(doc._id, doc);
    }
    for (const space of spaces) {
      const visible = await ctx.db
        .query("documents")
        .withIndex("bySpace", (q) => q.eq("space", space).gt("team", undefined))
        .collect();
      for (const doc of visible) if (doc.team) docs.set(doc._id, doc);
    }
    const prefs = await ctx.db
      .query("preferences")
      .withIndex("bySubject", (q) => q.eq("subject", user))
      .collect();
    // A link is discoverable only after this account opened it. Recheck the
    // active link on each read. Personal preferences confer no permission.
    for (const pref of prefs) {
      if (docs.has(pref.document)) continue;
      const linked = await ctx.db.get(pref.document);
      if (linked?.link) docs.set(linked._id, linked);
    }
    const settings = new Map(prefs.map((p) => [p.document, p]));
    const result = await Promise.all(
      Array.from(docs.values(), async (doc) => {
        const pref = settings.get(doc._id);
        return {
          id: doc._id,
          title: doc.title || doc.automatic || "Untitled",
          updated: doc.updated,
          preview: doc.preview,
          shared: doc.owner !== user,
          sharedByMe:
            doc.owner === user &&
            !!(
              doc.link ||
              doc.team ||
              (await ctx.db
                .query("grants")
                .withIndex("byDocument", (q) => q.eq("document", doc._id))
                .first())
            ),
          space: doc.space && spaces.has(doc.space) ? doc.space : undefined,
          star: !!pref?.star,
          folder: pref?.folder || "",
          archived: !!pref?.archived,
        };
      }),
    );
    return result.sort((a, b) => b.updated - a.updated);
  },
});

export const open = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const user = await identify(ctx);
    const id = ctx.db.normalizeId("documents", key);
    const doc = id && (await ctx.db.get(id));
    if (!doc) return null;
    const permission = await access(ctx, doc, user);
    if (!permission) return null;
    const grants =
      permission === "owner"
        ? await ctx.db
            .query("grants")
            .withIndex("byDocument", (q) => q.eq("document", doc._id))
            .collect()
        : [];
    const space = doc.space && (await member(ctx, user, doc.space)) ? await ctx.db.get(doc.space) : null;
    return {
      id: doc._id,
      title: doc.title,
      permission,
      link: doc.link,
      team: doc.team,
      space: space?._id,
      workspace: space && !space.personal ? space.name : undefined,
      grants: await Promise.all(
        grants.map(async ({ _id, email, role, subject }) => {
          const profile =
            subject &&
            (await ctx.db
              .query("profiles")
              .withIndex("bySubject", (q) => q.eq("subject", subject))
              .unique());
          return {
            id: _id,
            email,
            role,
            name: profile ? profile.name : undefined,
            avatar: profile ? profile.avatar : undefined,
          };
        }),
      ),
    };
  },
});

export const create = mutation({
  args: {
    template: v.optional(v.union(v.literal("Journal"), v.literal("Research"), v.literal("Engineering"))),
    title: v.optional(v.string()),
    space: v.optional(v.id("spaces")),
  },
  handler: async (ctx, { title, space, template }): Promise<Id<"documents">> => {
    const owner = await identify(ctx);
    const workspace = space ?? (await personal(ctx, owner));
    if (!(await member(ctx, owner, workspace))) throw new ConvexError("Workspace unavailable.");
    const content = scenes[template ?? "Blank page"];
    const initial = manuscript.nodeFromJSON(content);
    initial.check();
    const id = await ctx.db.insert("documents", {
      preview: initial.textBetween(0, initial.content.size, "\n").slice(0, 320),
      automatic: initial.firstChild?.textContent.slice(0, 72),
      owner,
      space: workspace,
      title: title?.trim().slice(0, 96) || "",
      updated: Date.now(),
    });
    await sync.create(ctx, id, content);
    return id;
  },
});

export const rename = mutation({
  args: { id: v.id("documents"), title: v.string() },
  handler: async (ctx, { id, title }) => {
    await authorize(ctx, id, "write");
    await ctx.db.patch(id, { title: title.trim().slice(0, 96), updated: Date.now() });
  },
});

export const share = mutation({
  args: {
    id: v.id("documents"),
    email: v.optional(v.string()),
    team: v.optional(v.boolean()),
    grant: v.optional(v.id("grants")),
    role: v.union(role, v.null()),
  },
  handler: async (ctx, { id, email, role, team, grant }) => {
    const { user, doc } = await authorize(ctx, id, "owner");
    if (team) {
      if (
        role &&
        (!doc.space || !(await member(ctx, user, doc.space)) || (await ctx.db.get(doc.space))?.personal)
      )
        throw new ConvexError("Workspace unavailable.");
      return ctx.db.patch(id, { team: role ?? undefined });
    }
    if (email === undefined) return ctx.db.patch(id, { link: role ?? undefined });
    const address = email.trim().toLowerCase();
    if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
      throw new ConvexError("Enter a valid email address.");
    const existing = await ctx.db
      .query("grants")
      .withIndex("byDocument", (q) => q.eq("document", id).eq("email", address))
      .unique();
    if (grant && grant !== existing?._id) throw new ConvexError("Access changed. Add this address again.");
    if (existing) {
      if (role && existing.subject) {
        const profile = await ctx.db
          .query("profiles")
          .withIndex("byEmail", (q) => q.eq("email", address))
          .unique();
        if (profile?.subject !== existing.subject)
          throw new ConvexError("Remove this address and add it again.");
      }
      if (!role) await ctx.db.delete(existing._id);
      else await ctx.db.patch(existing._id, { role });
    } else if (role) {
      const profile = await ctx.db
        .query("profiles")
        .withIndex("byEmail", (q) => q.eq("email", address))
        .unique();
      if (profile?.subject === user) throw new ConvexError("You already own this document.");
      await ctx.db.insert("grants", { document: id, email: address, role, subject: profile?.subject });
    }
  },
});

export const organize = mutation({
  args: {
    id: v.id("documents"),
    star: v.optional(v.boolean()),
    folder: v.optional(v.string()),
    archived: v.optional(v.boolean()),
  },
  handler: async (ctx, { id, star, folder, archived }) => {
    const { user } = await authorize(ctx, id, "read");
    const prior = await ctx.db
      .query("preferences")
      .withIndex("bySubject", (q) => q.eq("subject", user).eq("document", id))
      .unique();
    const fields = {
      star: star ?? prior?.star ?? false,
      archived: archived ?? prior?.archived ?? false,
      folder: folder?.trim().slice(0, 60) ?? prior?.folder ?? "",
    };
    if (prior) await ctx.db.patch(prior._id, fields);
    else await ctx.db.insert("preferences", { subject: user, document: id, ...fields });
  },
});
