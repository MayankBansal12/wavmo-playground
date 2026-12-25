import { convexTest } from "convex-test";
import sync from "@convex-dev/prosemirror-sync/test";
import { expect, test } from "vitest";
import { Transform } from "@tiptap/pm/transform";
import { review } from "../src/cloud/history";
import { manuscript } from "../convex/manuscript";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";

async function setup() {
  const t = convexTest(schema, {
    "../convex/activity.ts": () => import("../convex/activity"),
    "../convex/spaces.ts": () => import("../convex/spaces"),
    "../convex/_generated/api.ts": () => import("../convex/_generated/api"),
    "../convex/users.ts": () => import("../convex/users"),
    "../convex/documents.ts": () => import("../convex/documents"),
    "../convex/writing.ts": () => import("../convex/writing"),
    "../convex/presence.ts": () => import("../convex/presence"),
  });
  sync.register(t);
  const owner = t.withIdentity({ subject: "alice" });
  const guest = t.withIdentity({ subject: "bob" });
  const id = await owner.mutation(api.documents.create, { title: "Shared draft" });
  return { t, owner, guest, id };
}
const email = "bob@example.test";
test("private by default, including snapshots, steps and live presence", async () => {
  const { t, guest, id } = await setup();
  await expect(t.query(api.documents.list)).rejects.toThrow();
  expect(await guest.query(api.documents.open, { key: id })).toBeNull();
  await expect(guest.query(api.writing.getSnapshot, { id })).rejects.toThrow();
  await expect(guest.query(api.writing.getSteps, { id, version: 1 })).rejects.toThrow();
  await expect(guest.query(api.presence.peers, { id })).rejects.toThrow();
  await expect(guest.mutation(api.documents.share, { id, role: "editor" })).rejects.toThrow();
});

test("pending grant requires verified registration, viewers cannot mutate, revocation cuts off sync", async () => {
  const { t, owner, guest, id } = await setup();
  await owner.mutation(api.documents.share, { id, email: email.toUpperCase(), role: "viewer" });
  await t.mutation(internal.users.register, { subject: "bob", name: "Bob" });
  expect(await guest.query(api.documents.list)).toHaveLength(0);
  await t.mutation(internal.users.register, { subject: "bob", name: "Bob", email });
  expect(await guest.query(api.documents.list)).toHaveLength(1);
  expect(await guest.query(api.documents.open, { key: id })).toMatchObject({
    permission: "viewer",
    grants: [],
  });
  expect(await guest.query(api.writing.latestVersion, { id })).toBe(1);
  await expect(guest.mutation(api.documents.rename, { id, title: "Changed" })).rejects.toThrow();
  await expect(
    guest.mutation(api.writing.submitSnapshot, { id, version: 2, content: "{}" }),
  ).rejects.toThrow();
  await expect(
    guest.mutation(api.writing.submitSteps, { id, version: 1, steps: ["{}"], clientId: 1 }),
  ).rejects.toThrow();
  await owner.mutation(api.documents.share, { id, email, role: "editor" });
  await guest.mutation(api.documents.rename, { id, title: "Renamed" });
  await expect(guest.mutation(api.documents.share, { id, role: "editor" })).rejects.toThrow();
  await owner.mutation(api.documents.share, { id, email, role: null });
  await expect(guest.query(api.writing.latestVersion, { id })).rejects.toThrow();
});

test("simultaneous writers receive competing steps and converge after rebasing", async () => {
  const { t, owner, guest, id } = await setup();
  await owner.mutation(api.documents.share, { id, role: "editor" });
  await expect(t.query(api.writing.latestVersion, { id })).rejects.toThrow();
  const step = (from: number, text: string) =>
    JSON.stringify({ stepType: "replace", from, to: from, slice: { content: [{ type: "text", text }] } });
  const first = step(1, "a");
  await owner.mutation(api.writing.submitSteps, { id, version: 1, steps: [first], clientId: 1 });
  const response = await guest.mutation(api.writing.submitSteps, {
    id,
    version: 1,
    steps: [step(1, "b")],
    clientId: 2,
  });
  expect(response).toMatchObject({ status: "needs-rebase", steps: [first] });
  const second = step(2, "b");
  await guest.mutation(api.writing.submitSteps, { id, version: 2, steps: [second], clientId: 2 });
  for (const writer of [owner, guest])
    expect(await writer.query(api.writing.getSteps, { id, version: 1 })).toMatchObject({
      steps: [first, second],
      version: 3,
    });
  await owner.mutation(api.documents.share, { id, role: null });
  expect(await guest.query(api.documents.open, { key: id })).toBeNull();
});

test("personal workspace stays private, team access requires joining and ends on removal", async () => {
  const { t, owner, guest } = await setup();
  const personal = (await owner.query(api.spaces.list))[0];
  expect(personal.personal).toBe(true);
  await expect(owner.mutation(api.spaces.invite, { space: personal.id, email })).rejects.toThrow();
  const space = await owner.mutation(api.spaces.create, { name: "Engineering" });
  const id = await owner.mutation(api.documents.create, { space });
  await owner.mutation(api.spaces.invite, { space, email });
  await owner.mutation(api.documents.share, { id, team: true, role: "editor" });
  await t.mutation(internal.users.register, { subject: "bob", name: "Bob", email });
  expect(await guest.query(api.spaces.list)).toHaveLength(2);
  expect(await guest.query(api.documents.open, { key: id })).toBeNull();
  await expect(guest.mutation(api.documents.create, { space })).rejects.toThrow();
  await guest.mutation(api.spaces.respond, { space, accept: true });
  expect(await guest.query(api.documents.list)).toHaveLength(1);
  await guest.mutation(api.documents.rename, { id, title: "Shared" });
  await guest.mutation(api.documents.organize, { id, star: true, folder: "Notes" });
  expect((await owner.query(api.documents.list)).find((f) => f.id === id)?.star).toBe(false);
  const own = await guest.mutation(api.documents.create, { space });
  await guest.mutation(api.documents.share, { id: own, team: true, role: "viewer" });
  expect(await owner.query(api.documents.open, { key: own })).toMatchObject({ permission: "viewer" });
  await owner.mutation(api.spaces.invite, { space, email, remove: true });
  expect(await owner.query(api.documents.open, { key: own })).toBeNull();
  const home = (await guest.query(api.spaces.list))[0];
  expect(await guest.query(api.documents.list)).toMatchObject([{ id: own, space: home.id }]);
  await expect(guest.query(api.writing.getSnapshot, { id })).rejects.toThrow();
});

test("a viewer receives live content without deleted passages, deltas or previous snapshots", async () => {
  const { owner, guest, id } = await setup();
  const write = async (version: number, step: object) =>
    owner.mutation(api.writing.submitSteps, { id, version, clientId: 1, steps: [JSON.stringify(step)] });
  await write(1, {
    stepType: "replace",
    from: 1,
    to: 1,
    slice: { content: [{ type: "text", text: "private" }] },
  });
  const content = JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "private" }] }],
  });
  await owner.mutation(api.writing.submitSnapshot, { id, version: 2, content });
  await write(2, { stepType: "replace", from: 1, to: 8 });
  await owner.mutation(api.documents.share, { id, role: "viewer" });
  const current = await guest.query(api.writing.getSnapshot, { id });
  expect(current).toMatchObject({ version: 3 });
  expect(current.content).not.toContain("private");
  await expect(guest.query(api.writing.getSnapshot, { id, version: 2 })).rejects.toThrow();
  await expect(guest.query(api.writing.getSteps, { id, version: 1 })).rejects.toThrow();
});

test("future versions, invalid steps and conflicting snapshots never overwrite accepted edits", async () => {
  const { owner, id } = await setup();
  const steps = [
    JSON.stringify({
      stepType: "replace",
      from: 1,
      to: 1,
      slice: { content: [{ type: "text", text: "kept" }] },
    }),
  ];
  await expect(
    owner.mutation(api.writing.submitSteps, { id, version: 2, clientId: 1, steps }),
  ).rejects.toThrow();
  await expect(
    owner.mutation(api.writing.submitSteps, { id, version: 1, clientId: 1, steps: ["{}"] }),
  ).rejects.toThrow();
  await owner.mutation(api.writing.submitSteps, { id, version: 1, clientId: 1, steps });
  const content = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });
  await expect(owner.mutation(api.writing.submitSnapshot, { id, version: 2, content })).rejects.toThrow();
  expect(await owner.query(api.writing.getSteps, { id, version: 1 })).toMatchObject({ steps, version: 2 });
});

test("verified email changes expire grants and team invitations without transferring them", async () => {
  const { t, owner, guest, id } = await setup();
  await t.mutation(internal.users.register, { subject: "bob", name: "Bob", email });
  await owner.mutation(api.documents.share, { id, role: "viewer", email });
  const grant = (await owner.query(api.documents.open, { key: id }))!.grants[0].id;
  const space = await owner.mutation(api.spaces.create, { name: "Team" });
  await owner.mutation(api.spaces.invite, { space, email });
  await t.mutation(internal.users.register, { subject: "bob", name: "Bob" });
  await t.mutation(internal.users.register, { subject: "carol", name: "Carol", email });
  const next = t.withIdentity({ subject: "carol" });
  await expect(owner.mutation(api.documents.share, { id, role: "editor", email, grant })).rejects.toThrow();
  for (const account of [guest, next]) {
    expect(await account.query(api.documents.open, { key: id })).toBeNull();
    expect(await account.query(api.spaces.list)).toHaveLength(1);
  }
  await owner.mutation(api.documents.share, { id, role: "viewer", email });
  expect(await next.query(api.documents.open, { key: id })).toMatchObject({ permission: "viewer" });
});

test("shared links appear only after opening and vanish again on revocation", async () => {
  const { owner, guest, id } = await setup();
  await owner.mutation(api.documents.share, { id, role: "viewer" });
  expect(await guest.query(api.documents.list)).toHaveLength(0);
  await guest.mutation(api.documents.organize, { id });
  expect(await guest.query(api.documents.list)).toMatchObject([{ id, shared: true }]);
  await owner.mutation(api.documents.share, { id, role: null });
  expect(await guest.query(api.documents.list)).toHaveLength(0);
});

test("display names survive reconnect and invitations and cursors do not disclose account emails", async () => {
  const { t, owner, guest, id } = await setup();
  const account = { subject: "alice", name: "", email: "alice@example.test" };
  await t.mutation(internal.users.register, account);
  expect(await owner.query(api.users.myName)).toBe("");
  await expect(owner.mutation(api.users.setName, { name: "  " })).rejects.toThrow();
  await owner.mutation(api.users.setName, { name: "Anya" });
  await t.mutation(internal.users.register, account);
  expect(await owner.query(api.users.myName)).toBe("Anya");
  await t.mutation(internal.users.register, { subject: "bob", name: "", email });
  const space = await owner.mutation(api.spaces.create, { name: "Writing" });
  await owner.mutation(api.spaces.invite, { space, email });
  const invite = (await guest.query(api.spaces.list)).find((s) => s.id === space);
  expect(invite?.inviter).toBe("Anya");
  expect(JSON.stringify(invite)).not.toContain(account.email);
  await owner.mutation(api.documents.share, { id, role: "viewer" });
  await owner.mutation(api.presence.update, { id, anchor: 1, head: 1 });
  const peers = await guest.query(api.presence.peers, { id });
  expect(peers).toMatchObject([{ name: "Anya" }]);
  expect(JSON.stringify(peers)).not.toContain(account.email);
});

const replace = (from: number, to: number, text?: string) =>
  JSON.stringify({
    stepType: "replace",
    from,
    to,
    slice: text ? { content: [{ type: "text", text }] } : undefined,
  });
async function historySetup() {
  const ctx = await setup();
  const { t, owner, guest, id } = ctx;
  await t.mutation(internal.users.register, { subject: "alice", name: "Alice" });
  await t.mutation(internal.users.register, { subject: "bob", name: "Bob" });
  await owner.mutation(api.documents.share, { id, role: "editor" });
  const write = (who: typeof owner, version: number, ...steps: string[]) =>
    who.mutation(api.writing.submitSteps, { id, version, clientId: 7, steps });
  const timeline = (cursor: string | null = null) =>
    owner.query(api.activity.timeline, { id, paginationOpts: { numItems: 20, cursor } });
  const load = (after: number, through: number) => owner.query(api.activity.changes, { id, after, through });
  const head = async () => {
    const snapshot = await owner.query(api.writing.getSnapshot, { id });
    if (!snapshot.content) throw Error("Missing head");
    return { doc: manuscript.nodeFromJSON(JSON.parse(snapshot.content)), version: snapshot.version };
  };
  return { ...ctx, write, timeline, load, head };
}

test("each accepted batch belongs to the authenticated editor and comparisons preserve attribution", async () => {
  const { owner, guest, write, head, timeline, load, id } = await historySetup();
  await write(owner, 1, replace(1, 1, "Hello"));
  await write(owner, 2, replace(6, 6, " world"));
  expect((await write(guest, 1, replace(1, 1, "retry"))).status).toBe("needs-rebase");
  await write(guest, 3, replace(7, 12, "Bob"));
  await write(owner, 4, replace(10, 10, "!"));
  const { doc, version } = await head();
  expect(version).toBe(5);
  expect(doc.textContent).toBe("Hello Bob!");
  const { page } = await timeline();
  expect(page).toMatchObject([
    { name: "Alice", start: 4, version: 5, mine: true },
    { name: "Bob", start: 3, version: 4, mine: false },
    { name: "Alice", start: 1, version: 3 },
  ]);
  const both = await review(doc, version, 3, 5, load);
  expect(both.target.textContent).toBe("Hello world");
  expect(both.parts).toEqual([
    { text: "Hello " },
    { kind: "removed", text: "world", group: page[1].id },
    { kind: "added", text: "Bob", group: page[1].id },
    { kind: "added", text: "!", group: page[0].id },
  ]);
  expect((await review(doc, version, 4, 3, load)).target.textContent).toBe("Hello Bob");
  expect((await review(doc, version, 1, 5, load)).target.textContent).toBe("");
  await owner.mutation(api.documents.share, { id, role: "viewer" });
  await expect(guest.query(api.activity.changes, { id, after: 1, through: 5 })).rejects.toThrow();
  await expect(
    guest.query(api.activity.timeline, { id, paginationOpts: { numItems: 20, cursor: null } }),
  ).rejects.toThrow();
  await expect(guest.query(api.activity.history, { id })).rejects.toThrow();
  expect((await guest.query(api.writing.getSnapshot, { id })).content).not.toContain("world");
});

test("replay across pages survives more than twenty versions without new snapshot files", async () => {
  const { t, owner, guest, write, head, timeline, load, id } = await historySetup();
  for (let i = 1; i <= 24; i++) await write(i % 2 ? owner : guest, i, replace(i, i, "x"));
  const { doc, version } = await head();
  await owner.mutation(api.writing.submitSnapshot, { id, version, content: JSON.stringify(doc.toJSON()) });
  const first = await timeline();
  expect(first.page).toHaveLength(20);
  expect((await timeline(first.continueCursor)).page).toHaveLength(4);
  expect(await t.run((ctx) => ctx.db.query("revisions").collect())).toHaveLength(0);
  const result = await review(doc, version, 2, 23, async (a, b) => (await load(a, b)).slice(0, 4));
  expect(result.target.textContent).toBe("x");
  expect(result.contributors).toHaveLength(21);
  await expect(review(doc, version, 2, 23, async (a, b) => (await load(a, b)).slice(1))).rejects.toThrow();
});

test("reversing overlapping marks and block changes restores the exact rich document", async () => {
  const { owner, guest, write, head, load } = await historySetup();
  const bold = (to: number) => JSON.stringify({ stepType: "addMark", from: 1, to, mark: { type: "bold" } });
  await write(owner, 1, replace(1, 1, "Cafe☕"), bold(3));
  const before = await head();
  await write(guest, 3, bold(6));
  const formatted = await head();
  await write(
    owner,
    4,
    JSON.stringify({
      stepType: "replace",
      from: 0,
      to: 7,
      slice: { content: [{ type: "drawing", attrs: { scene: "{}", svg: "test" } }] },
    }),
  );
  const now = await head();
  expect((await review(now.doc, now.version, 3, 4, load)).target.eq(before.doc)).toBe(true);
  expect((await review(now.doc, now.version, 4, 5, load)).target.eq(formatted.doc)).toBe(true);
  expect((await review(now.doc, now.version, 1, 5, load)).target.textContent).toBe("");
});

test("pre-tracking checkpoint files remain available to editors only", async () => {
  const { t, owner, guest, write, head, id } = await historySetup();
  const old = JSON.stringify((await head()).doc.toJSON());
  const revision = await t.run(async (ctx) => {
    const storage = await ctx.storage.store(new Blob([old]));
    return ctx.db.insert("revisions", { document: id, version: 1, title: "Early manuscript", storage });
  });
  await write(owner, 1, replace(1, 1, "Hello"));
  expect(await owner.query(api.activity.history, { id })).toMatchObject([{ id: revision, version: 1 }]);
  expect(await guest.mutation(api.activity.version, { revision })).toBe(old);
  await owner.mutation(api.documents.share, { id, role: "viewer" });
  await expect(guest.mutation(api.activity.version, { revision })).rejects.toThrow();
});

test("replacing one emoji with another highlights complete characters", async () => {
  const { owner, guest, write, head, load } = await historySetup();
  await write(owner, 1, replace(1, 1, "Hello 😃!"));
  await write(guest, 2, replace(7, 9, "😎"));
  const { doc, version } = await head();
  const result = await review(doc, version, 3, 2, load);
  expect(result.parts.map((p) => p.text)).toEqual(["Hello ", "😃", "😎", "!"]);
});

test("text and equation changes in the same revision both appear in the comparison", async () => {
  const { owner, guest, write, head, load } = await historySetup();
  const first = new Transform((await head()).doc).insert(1, [
    manuscript.node("mathInline", { latex: "x" }),
    manuscript.text(" = 42"),
  ]);
  await write(owner, 1, ...first.steps.map((step) => JSON.stringify(step.toJSON())));
  const next = new Transform(first.doc)
    .setNodeMarkup(1, undefined, { latex: "y" })
    .insert(7, manuscript.text("!"));
  await write(guest, 2, ...next.steps.map((step) => JSON.stringify(step.toJSON())));
  const { doc, version } = await head();
  const result = await review(doc, version, version, 2, load);
  expect(result.parts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "removed", text: "[x]" }),
      expect.objectContaining({ kind: "added", text: "[y]" }),
      expect.objectContaining({ kind: "added", text: "!" }),
    ]),
  );
});

test("comment-only grants allow discussions but never edits or deleted history", async () => {
  const { t, owner, guest, id } = await setup();
  await t.mutation(internal.users.register, { subject: "bob", name: "Bob", email });
  await guest.mutation(api.users.setName, { name: "Robert", avatar: 6 });
  await t.mutation(internal.users.register, { subject: "bob", name: "Bob", email });
  expect(await guest.query(api.users.myAvatar)).toBe(6);
  await owner.mutation(api.documents.share, { id, role: "viewer" });
  await owner.mutation(api.documents.share, { id, role: "commenter", email });
  expect((await guest.query(api.documents.open, { key: id }))?.permission).toBe("commenter");
  await guest.mutation(api.activity.comment, { id, quote: "", body: "Hello" });
  const [comment] = await owner.query(api.activity.discussion, { id });
  expect(comment).toMatchObject({ name: "Robert", avatar: 6, body: "Hello" });
  await guest.mutation(api.activity.comment, { id, parent: comment._id, quote: "", body: "Reply" });
  await expect(guest.mutation(api.documents.rename, { id, title: "Edited" })).rejects.toThrow();
  await expect(
    guest.mutation(api.writing.submitSteps, { id, version: 1, clientId: 2, steps: [replace(1, 1, "x")] }),
  ).rejects.toThrow();
  await expect(guest.query(api.writing.getSnapshot, { id, version: 1 })).rejects.toThrow();
  await expect(guest.query(api.activity.changes, { id, after: 1, through: 2 })).rejects.toThrow();
  await owner.mutation(api.documents.share, { id, role: null, email });
  await expect(guest.mutation(api.activity.comment, { id, quote: "", body: "Denied" })).rejects.toThrow();
  await owner.mutation(api.documents.share, { id, role: "commenter" });
  await guest.mutation(api.activity.resolve, { id: comment._id, resolved: true });
});

test.each(["Journal", "Research", "Engineering"] as const)(
  "cloud %s examples start private with an editable first version",
  async (template) => {
    const { owner, guest } = await setup();
    const id = await owner.mutation(api.documents.create, { template });
    const initial = await owner.query(api.writing.getSnapshot, { id });
    expect(initial).toMatchObject({ version: 1 });
    const doc = manuscript.nodeFromJSON(JSON.parse(initial.content!));
    doc.check();
    expect(doc.firstChild?.type.name).toBe("heading");
    expect((await owner.query(api.documents.list)).find((d) => d.id === id)?.preview).toContain(
      doc.firstChild?.textContent,
    );
    expect(await guest.query(api.documents.open, { key: id })).toBeNull();
    await owner.mutation(api.writing.submitSteps, {
      id,
      version: 1,
      clientId: 3,
      steps: [replace(1, 1, "New ")],
    });
    expect((await owner.query(api.writing.getSnapshot, { id })).content).toContain("New ");
  },
);

test("Shared includes the owner's outgoing grants and clears when all access is restricted", async () => {
  const { owner, id } = await setup();
  const listed = async () => (await owner.query(api.documents.list)).find((d) => d.id === id);
  expect(await listed()).toMatchObject({ shared: false, sharedByMe: false });
  await owner.mutation(api.documents.share, { id, email, role: "commenter" });
  expect(await listed()).toMatchObject({ shared: false, sharedByMe: true });
  await owner.mutation(api.documents.share, { id, role: "viewer" });
  await owner.mutation(api.documents.share, { id, email, role: null });
  expect((await listed())?.sharedByMe).toBe(true);
  await owner.mutation(api.documents.share, { id, role: null });
  expect((await listed())?.sharedByMe).toBe(false);
});
