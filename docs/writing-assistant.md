# How Wavmo’s writing assistant works

Wavmo makes at most one model call per message. The editor chooses what writing to share, the server limits what the model can return, and the writer decides whether the result changes the document. This surrounding code is the **harness**.

All model requests go to DeepSeek V4.1 Flash through OpenCode Go’s chat completions endpoint. [network.ts](../apps/server/src/network.ts) fixes the model ID to `deepseek-v4.1-flash`. An old `OPENCODE_MODEL` value has no effect. OpenCode Go controls which release its model ID serves. There is no second model for routing, checking or fallback.

## A rewrite from start to finish

Suppose a writer selects “Revenue increased by **12%** during the month of June.” and asks “Tighten this. Keep the percentage and month.”

1. [Chat.tsx](../apps/web/src/editor/Chat.tsx) captures the current version, the selection and its boundaries. [Review.tsx](../apps/web/src/editor/Review.tsx) splits the selection at formatting boundaries. The editor keeps the positions and bold mark locally.
2. The browser sends the selected writing to `POST /api/chat`. [index.ts](../apps/server/src/index.ts) checks the request schema and byte budget before charging Redis quota. [writingTask.ts](../apps/server/src/writingTask.ts) recognises “Tighten” as a revision request.
3. The server builds task instructions and a user message. The relevant fields of the model input look like this.

```json
{
  "userPrompt": "Tighten this. Keep the percentage and month.",
  "layout": [0, 1, 2],
  "editable": [
    {"id": 0, "text": "Revenue increased by "},
    {"id": 1, "text": "12%"},
    {"id": 2, "text": " during the month of June."}
  ]
}
```

4. DeepSeek can return just the changed runs. An example response follows.

```json
{"explanation":"I shortened the opening and kept the figure and month.","changes":[{"id":0,"text":"Revenue rose "},{"id":2,"text":" in June."}]}
```

5. The server attaches the known action, checks the response schema and validates each ID. The browser checks that the document is still the same, computes the differences and previews “Revenue rose **12%** in June.” The unchanged run retains its mark.
6. **Accept all** applies the selected changes in one undoable editor transaction. **Discard all** leaves the text as it was. A writer can also decide individual changes. These decisions, preview toggles and undo run locally.

The example illustrates an important limit. Bold text is still editable. Wavmo preserves the formatting of a run, but the model could propose a different number. The writer still has to check meaning and facts.

## What decides the action

[writingTask.ts](../apps/server/src/writingTask.ts) checks English command patterns together with the editor state. It builds different instructions for each action. The ordering matters.

| Writer’s request | Result | Where it appears |
| --- | --- | --- |
| “Why does this feel slow?” or “Sketch an outline” | `answer` | Chat |
| “Review this. Feedback only.” | `review` or `answer` | Chat, with optional notes linked to exact quotes |
| “Write an introduction” | `draft` | New prose on a blank page or at the end of the document |
| “Tighten this paragraph” | `edit` | Changes to authorised text runs |
| “Proofread this” | `proofread` | Corrections with individual review controls |
| “Continue writing” with a pinned cursor | `insert` | New text at the saved insertion point |

Recognised questions and feedback-only instructions take priority. A pinned cursor lets the assistant continue the writing. Asking to proofread or rewrite with only that cursor attached keeps the response in chat. If the document changes, **Update cursor** captures a new insertion point before sending. “Shorter” on a draft revises that draft. “Shorter” on a proofreading proposal stays in proofreading mode. The model may return an answer when it needs clarification.

For ambiguous wording, DeepSeek chooses among the actions permitted by the available context. Without editable text it cannot replace existing prose. Without a pinned cursor it cannot propose an insertion. The same model call asks for one short explanation alongside each proposal. If the writer explicitly requests an explanation, the server requires one before releasing the edit.

Answers stay in chat. A proposal opens on the suggested wording in the editor, with its explanation or a short excerpt in chat. The history button toggles the original where there is existing text to compare. [draftBlocks.ts](../apps/web/src/editor/draftBlocks.ts) converts new drafts to editor nodes for both preview and acceptance. It supports paragraphs, headings, lists, quotes and inline emphasis. Unsupported blocks fall back to literal text. Existing passages keep their own formatting and block boundaries.

## Structured proposals

The editor advertises its supported placement for this request. [structured.ts](../apps/server/src/structured.ts) defines a strict list of allowed blocks. The server chooses whether to append, replace or style existing content. New prose can include a diagram, formula or example when it makes a lesson clearer. The model supplies content and a short explanation. It never supplies editor positions, executable blocks, scene files, HTML or SVG.

[structuredReview.ts](../apps/web/src/editor/structuredReview.ts) builds one validated ProseMirror fragment before showing the proposal. Formatting instructions operate on existing words and known editor styles. Exact quotes must be unique. The editor preserves marked phrases during restructuring when it can match them unambiguously. It rejects a proposal that would flatten protected content. Partial paragraphs keep their unselected text locally. Accepting commits the reviewed fragment in one history event. Follow-up requests use only the new passage.

[assistantDiagram.ts](../apps/web/src/editor/assistantDiagram.ts) loads on demand. Mermaid flowcharts, sequence, state, class and entity relationship diagrams are eligible. The editor checks size and syntax restrictions and rejects conversions that produce images. It stores the generated scene and SVG preview locally. An isolated generated drawing can supply its Mermaid source for a follow-up. Saving a manual change in Excalidraw replaces the scene without the old Mermaid source. The assistant cannot overwrite that drawing from stale source.

## What the assistant remembers

[store.ts](../apps/web/src/editor/store.ts) saves conversations, unsent prompts, suggestions, attachments and preferences in the browser’s IndexedDB, keyed by document. Revision checks preserve a conflicting chat from another tab as a separate conversation. Redis tracks request quotas. The model receives a bounded selection of context on each request.

- **Writing.** Opening chat makes no model request. Before the first typed message on a nonempty page without an attachment, the writer chooses whether to share the document. Document attachments follow edits within the same file. A pinned selection stays limited to the same passage as the writer edits elsewhere. A cursor request includes up to 1,200 characters before and 300 after the cursor. A separate read-only reference can include up to 40,000 characters.
- **Alternatives.** A selected passage limits the server to answers, feedback and replacements. A request for alternatives can return plain text for a single run or an array of replacement strings for each formatted option. Choosing one builds a local replacement against the same selection and document version without a second model call. Unmatched choices stay in chat.
- **History.** [conversation.ts](../apps/web/src/editor/conversation.ts) includes up to six eligible exchanges, plus document preferences and recent review decisions. Attachment and reference IDs separate contexts, even for identical text. Accepting a generated passage can carry its earlier unattached planning turns forward. Older turns are removed first when the request is too large.
- **Refinement.** The server receives the pending wording and recent decisions. A rejected edit is excluded from the pending candidate. The model can still suggest similar wording again. Opening an old suggestion locally does not authorise sending a detached source.
- **Limits.** [assistant.json](../packages/config/assistant.json) sets the 96 KiB request budget, 16,000-character prompt cap, 5,000-run cap, 8,192 output token limit and 40,000-byte response limit. A large manuscript can require selecting a smaller passage.

## Streaming, safety and recovery

[providerStream.ts](../apps/server/src/providerStream.ts) reads visible content from the provider stream. The server sends newline-delimited JSON to the editor. Answer and review text can appear progressively. The parser keeps reasoning fields out of chat and holds edit content and review notes for validation. Plain text is accepted only for a fixed plain draft or read-only chat.

The server rejects malformed edits, duplicate or unknown IDs, empty replacements and newlines inside an existing run. For a gap with writing on both sides, it verifies that the completed passage preserves both sides exactly, then extracts the insertion. A failed or interrupted call leaves the prompt available for a manual retry. There is no automatic repair call.

[Review.tsx](../apps/web/src/editor/Review.tsx) uses ProseMirror decorations for previews. For ordinary edits the editor restricts replacements to eligible paragraph and heading text, skipping inline code and atomic nodes. Protected content can still be present as read-only context if the surrounding document was attached. A local document fingerprint includes formatting and rich blocks so the editor can recognise a restored original after undo. A changed document cannot silently receive an older proposal.

The harness cannot verify facts, browse, retrieve unrelated documents, or guarantee that a rewrite preserves meaning. English command patterns can miss indirect or multilingual requests. The most useful distinction when debugging is whether the request chose the wrong action, the model produced poor writing, or validation prevented an unsafe change.

## Verification

Run `bun test` from `apps/server` for controlled provider and stream tests. From the repository root, `pnpm check-types` checks both applications. The browser suites in [assistant.spec.ts](../apps/web/tests/assistant.spec.ts), [structure.spec.ts](../apps/web/tests/structure.spec.ts) and [conversation.spec.ts](../apps/web/tests/conversation.spec.ts) exercise review, context, undo and failure handling with controlled responses. Live checks use the running app with an OpenCode Go key and Redis and consume provider quota.
