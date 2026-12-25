import { test, expect, vi, afterEach } from "vitest";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { closeHistory, history, undo, redo } from "@tiptap/pm/history";
import { RestoreStep } from "../src/cloud/history";
import { collab, receiveTransaction, sendableSteps } from "prosemirror-collab";
import type { Editor } from "@tiptap/core";
import { manuscript } from "../convex/manuscript";
import { Recovery } from "../src/cloud/Recovery";

const effects = vi.hoisted(() => ({ cleanup: () => {} }));
vi.mock("react", () => ({
  useState: () => ["", vi.fn()],
  useLayoutEffect: (setup: () => () => void) => {
    effects.cleanup = setup();
  },
}));
afterEach(() => vi.unstubAllGlobals());

test("immediate teardown saves unconfirmed changes independently of an earlier draft", () => {
  const key = "inkwrite.pending/alice/file";
  const items = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => items.get(k),
    setItem: (k: string, v: string) => items.set(k, v),
    removeItem: (k: string) => items.delete(k),
  });
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  for (const text of ["first", "second"]) {
    let change = (_event: { transaction: Transaction }) => {};
    const editor = {
      state: EditorState.create({ schema: manuscript, plugins: [collab()] }),
      on: (_event: string, fn: typeof change) => {
        change = fn;
      },
      off: vi.fn(),
    };
    Recovery({ editor: editor as unknown as Editor, account: "alice", file: "file" });
    const transaction = editor.state.tr.insertText(text);
    editor.state = editor.state.apply(transaction);
    change({ transaction });
    if (text === "second") window.dispatchEvent(new Event("pagehide"));
    effects.cleanup();
  }
  expect([...items.values()][0]).toContain("first");
  expect([...items.values()][1]).toContain("second");
  expect(items.size).toBe(2);
});

test.each(["restore", "typing"])("a concurrent replacement never silently drops pending %s", (operation) => {
  const items = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => items.get(k),
    setItem: (k: string, v: string) => items.set(k, v),
    removeItem: (k: string) => items.delete(k),
  });
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  const draft = vi.fn(),
    notice = vi.fn();
  window.addEventListener("inkwrite:draft", draft);
  window.addEventListener("inkwrite:notice", notice);
  const doc = (text: string) =>
    manuscript.node("doc", null, [manuscript.node("paragraph", null, [manuscript.text(text)])]);
  let change = (_event: { transaction: Transaction }) => {};
  const editor = {
    state: EditorState.create({ doc: doc("Current"), plugins: [collab({ clientID: 1, version: 3 })] }),
    on: (_event: string, fn: typeof change) => {
      change = fn;
    },
    off: vi.fn(),
  };
  function dispatch(transaction: Transaction) {
    editor.state = editor.state.apply(transaction);
    change({ transaction });
  }
  Recovery({ editor: editor as unknown as Editor, account: "alice", file: "file" });
  const before = editor.state;
  const restore = new RestoreStep(0, before.doc.content.size, doc("Old").slice(0));
  const typing = before.tr.insertText("NEW", 4);
  dispatch(operation === "restore" ? before.tr.step(restore) : typing);
  const incoming =
    operation === "restore"
      ? typing.steps
      : before.tr.replaceWith(0, before.doc.content.size, doc("Old").content).steps;
  dispatch(receiveTransaction(editor.state, incoming, [2]));
  expect(sendableSteps(editor.state)).toBeNull();
  expect(editor.state.doc.textContent).toBe(operation === "restore" ? "CurNEWrent" : "Old");
  effects.cleanup();
  if (operation === "restore") {
    expect(notice).toHaveBeenCalledOnce();
    expect(items.size).toBe(0);
  } else {
    expect(draft).toHaveBeenCalledOnce();
    expect([...items.values()][0]).toContain("CurNEWrent");
  }
});

test.each(["immediate", "received", "in flight"])("undoing a restore respects later edits (%s)", (timing) => {
  const doc = (text: string) =>
    manuscript.node("doc", null, [manuscript.node("paragraph", null, [manuscript.text(text)])]);
  let state = EditorState.create({
    doc: doc("Current"),
    plugins: [collab({ clientID: 1, version: 3 }), history()],
  });
  const dispatch = (tr: Transaction) => {
    state = state.apply(tr);
  };
  const restore = new RestoreStep(0, state.doc.content.size, doc("Old").slice(0));
  dispatch(closeHistory(state.tr).step(restore));
  dispatch(closeHistory(state.tr));
  dispatch(receiveTransaction(state, [restore], [1]));
  const edit = state.tr.insertText("NEW", 2).steps;
  if (timing === "received") dispatch(receiveTransaction(state, edit, [2]));
  undo(state, dispatch);
  if (timing === "immediate") {
    expect(state.doc.textContent).toBe("Current");
    dispatch(receiveTransaction(state, [...sendableSteps(state)!.steps], [1]));
    redo(state, dispatch);
    expect(state.doc.textContent).toBe("Old");
  } else {
    if (timing === "in flight") dispatch(receiveTransaction(state, edit, [2]));
    expect(state.doc.textContent).toBe("ONEWld");
    expect(sendableSteps(state)).toBeNull();
  }
});
