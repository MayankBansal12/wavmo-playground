import { v, ConvexError } from "convex/values";
import { authorize } from "./documents";
import { internal } from "./_generated/api";
import { mutation, internalQuery, action } from "./_generated/server";

export const upload = mutation({
  args: { id: v.id("documents"), bytes: v.bytes(), contentType: v.string() },
  handler: async (ctx, { id, bytes, contentType }) => {
    await authorize(ctx, id, "write");
    if (bytes.byteLength > 5000000 || !/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(contentType))
      throw new ConvexError("Unsupported image.");
    const storage = await ctx.storage.store(new Blob([bytes], { type: contentType }));
    return await ctx.db.insert("media", { document: id, storage, contentType });
  },
});
export const locate = internalQuery({
  args: { id: v.id("media") },
  handler: async (ctx, { id }) => {
    const file = await ctx.db.get(id);
    if (!file) return null;
    await authorize(ctx, file.document, "read");
    return file;
  },
});
export const download = action({
  args: { id: v.id("media") },
  handler: async (ctx, { id }): Promise<{ bytes: ArrayBuffer; type: string } | null> => {
    const file = await ctx.runQuery(internal.media.locate, { id });
    if (!file) return null;
    const blob = await ctx.storage.get(file.storage);
    return blob ? { bytes: await blob.arrayBuffer(), type: file.contentType } : null;
  },
});
