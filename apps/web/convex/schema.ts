import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const role = v.union(v.literal("viewer"), v.literal("commenter"), v.literal("editor"));
export default defineSchema({
  media: defineTable({ document: v.id("documents"), storage: v.id("_storage"), contentType: v.string() }),
  // Timeline entries are lightweight. Only fetch the reverse edits on demand.
  editGroups: defineTable({
    document: v.id("documents"),
    author: v.string(),
    start: v.number(),
    version: v.number(),
    time: v.number(),
    replacement: v.boolean(),
  }).index("byDocument", ["document", "start"]),
  reverseEdits: defineTable({
    document: v.id("documents"),
    group: v.id("editGroups"),
    start: v.number(),
    version: v.number(),
    undo: v.string(),
  }).index("byDocument", ["document", "version"]),
  // Read-only checkpoints created before author tracking.
  revisions: defineTable({
    document: v.id("documents"),
    storage: v.id("_storage"),
    title: v.string(),
    version: v.number(),
  }).index("byDocument", ["document", "version"]),
  comments: defineTable({
    document: v.id("documents"),
    author: v.string(),
    name: v.string(),
    quote: v.string(),
    body: v.string(),
    resolved: v.boolean(),
    parent: v.optional(v.id("comments")),
  }).index("byDocument", ["document"]),
  spaces: defineTable({
    owner: v.string(),
    name: v.string(),
    personal: v.boolean(),
  }).index("byOwner", ["owner", "personal"]),
  members: defineTable({
    space: v.id("spaces"),
    subject: v.optional(v.string()),
    email: v.optional(v.string()),
    accepted: v.boolean(),
  })
    .index("bySpace", ["space", "email"])
    .index("bySubject", ["subject", "space"])
    .index("byEmail", ["email", "subject"]),
  preferences: defineTable({
    subject: v.string(),
    document: v.id("documents"),
    star: v.boolean(),
    folder: v.string(),
    archived: v.boolean(),
  }).index("bySubject", ["subject", "document"]),
  profiles: defineTable({
    avatar: v.optional(v.number()),
    customName: v.optional(v.string()),
    subject: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
  })
    .index("bySubject", ["subject"])
    .index("byEmail", ["email"]),
  documents: defineTable({
    owner: v.string(),
    title: v.string(),
    updated: v.number(),
    link: v.optional(role),
    space: v.optional(v.id("spaces")),
    team: v.optional(role),
    preview: v.optional(v.string()),
    automatic: v.optional(v.string()),
  })
    .index("byOwner", ["owner", "updated"])
    .index("byOwnerSpace", ["owner", "space"])
    .index("bySpace", ["space", "team"]),
  grants: defineTable({
    document: v.id("documents"),
    email: v.string(),
    role,
    subject: v.optional(v.string()),
  })
    .index("byDocument", ["document", "email"])
    .index("bySubject", ["subject", "document"])
    .index("byEmail", ["email", "subject"]),
  presence: defineTable({
    avatar: v.optional(v.number()),
    document: v.id("documents"),
    subject: v.string(),
    name: v.string(),
    time: v.number(),
    head: v.number(),
    anchor: v.number(),
  })
    .index("byDocument", ["document", "subject"])
    .index("byTime", ["time"]),
});
