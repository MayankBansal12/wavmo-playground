# How Inkwrite’s writing assistant works

Inkwrite makes at most one model call per message. The editor chooses what writing to share, the server limits what the model can return, and the writer decides whether the result changes the document. This surrounding code is the **harness**.

All model requests go to DeepSeek V4.1 Flash through OpenCode Go’s chat completions endpoint. [network.ts](../apps/server/src/network.ts) fixes the model ID to `deepseek-v4.1-flash`. An old `OPENCODE_MODEL` value has no effect. OpenCode Go controls which release its model ID serves. There is no second model for routing, checking or fallback.

## A rewrite from start to finish

Suppose a writer selects “Revenue increased by **12%** during the month of June.” and asks “Tighten this. Keep the percentage and month.”

1. [Chat.tsx](../apps/web/src/editor/Chat.tsx) captures the current version, the selection and its boundaries. [Review.tsx](../apps/web/src/editor/Review.tsx) splits the selection at formatting boundaries. The editor keeps the positions and bold mark locally.
2. The browser sends the selected writing to `POST /api/chat`. [index.ts](../apps/server/src/index.ts) checks the request schema and byte budget before calling the model. [writingTask.ts](../apps/server/src/writingTask.ts) derives permitted actions from the attached content.
3. The server builds task instructions and a user message. The relevant fields of the model input look like this.

```json
{
  "userPrompt": "Tighten this. Keep the percentage and month.",
  "document": [{"id":"b1","type":"paragraph","content":[0,1,2],"marked":[1]}],
  "editable": [
    {"id": 0, "text": "Revenue increased by "},
    {"id": 1, "text": "12%"},
    {"id": 2, "text": " during the month of June."}
  ]
}
```

4. DeepSeek can return just the changed runs. An example response follows.

```json
{"kind":"edit","explanation":"I shortened the opening and kept the figure and month.","changes":[{"id":0,"text":"Revenue rose "},{"id":2,"text":" in June."}]}
```

5. The server checks the response schema and validates each ID. The browser checks that the targeted blocks are still the same, computes the differences and previews “Revenue rose **12%** in June.” The unchanged run retains its mark.
6. **Accept all** applies the selected changes in one undoable editor transaction. **Discard all** leaves the text as it was. A writer can also decide individual changes. These decisions, preview toggles and undo run locally.

The example illustrates an important limit. Bold text is still editable. Inkwrite preserves the formatting of a run, but the model could propose a different number. The writer still has to check meaning and facts.

## How the editor controls access

[documentMap.ts](../apps/web/src/editor/documentMap.ts) numbers the visible blocks in the request snapshot. A selected passage starts at `b1` even halfway down the page. Each block contains fixed text or numbers referencing editable runs. Rich marks, link destinations, editor positions and hand-drawn scenes stay local. Only a generated drawing with its original Mermaid source is eligible for replacement. A cursor grants insertion at that gap alone. With no document attached the model can suggest new material, but cannot target existing blocks.

[writingTask.ts](../apps/server/src/writingTask.ts) supplies the available response formats in one call. DeepSeek chooses how to answer. Explicit feedback-only requests disable edits. The older plain-text API has a separate compatibility path for callers without a block map.

- Questions get a direct answer in chat, even while reviewing changes. An outline can be previewed in the document without another call.
- A review can include up to five comments linked to exact phrases. **Fix this** previews the accompanying wording locally. Comments without a safe replacement remain advice. New numerical figures are excluded from these shortcuts. This check cannot guarantee factual accuracy.
- Rewrites and proofreading use run-level changes with individual decisions. Writers can also choose a suggested alternative to preview.
- New drafts, mixed changes and structural edits use a single proposal. A refinement returns the complete updated proposal against the same original snapshot. This lets the writer move an insertion before accepting it.

## Structured proposals

[structured.ts](../apps/server/src/structured.ts) defines six operations. `insert` places new material after an authorized block or at a permitted boundary. `replace` converts a block or a range. `edit` revises wording or adds inline maths inside prose. `format` changes editor styles. `move` relocates existing blocks without regenerating them. `table` updates a grid in place. The editor checks targets and derives the location summary from the validated changes.

[structuredReview.ts](../apps/web/src/editor/structuredReview.ts) builds native editor fragments. The editor checks exact quotes, preserves unselected text and reuses marked phrases when it can match them unambiguously. It rejects overlapping changes and conversions that would flatten protected content. The editor previews all changes in the original document, then commits them together in one undoable transaction on **Accept**.

[assistantDiagram.ts](../apps/web/src/editor/assistantDiagram.ts) loads on demand. Mermaid flowcharts, sequence, state, class and entity relationship diagrams are eligible. The editor checks size and syntax restrictions and rejects conversions that produce images. It stores the generated scene and SVG preview locally. An isolated generated drawing can supply its Mermaid source for a follow-up. Saving a manual change in Excalidraw replaces the scene without the old Mermaid source. The assistant cannot overwrite that drawing from stale source.

## Tables

A table is a native editor block. The writer can create one with `/table`, paste a spreadsheet, convert selected text, ask for a table from an attached image or add a Markdown table from a chat answer. **Add to document** reuses the existing answer locally. Pasting spreadsheet text leaves formulas as literal strings.

[table.ts](../apps/server/src/table.ts) defines a rectangular grid and a small set of changes. Row and column numbers start at one within the shared rectangle, including a header when present. With a cell selection the browser sends just that rectangle, even when its cells occupy separate ranges in the document. Only cell text and style updates are permitted there. Sharing a whole table enables row and column changes, sorting, transposing, headers, stripes, borders and calculations. The assistant can work with up to 200 rows, 24 columns, 1,500 cells total and 4,000 characters per cell, subject to message limits. Merged or larger tables are read-only text in whole-document requests.

[tablePlan.ts](../apps/web/src/editor/tablePlan.ts) builds the preview from local nodes. Sorting keeps each row's formatting and links. A text replacement that would damage protected marks is refused. Independent cell replacements have separate decisions. Related transformations accept together in a single undo step. Review again can reopen remaining changes against the matching document.

Sums, averages, percentage shares and maximum highlighting use the editor's copy of the numbers. Numeric columns use a decimal point and optional thousands commas. Currency symbols and percentage suffixes must match throughout. Empty cells, mixed units, zero totals for shares and unsafe magnitudes stop the calculation. The resulting values are snapshots. Previously generated summary rows are excluded from subsequent calculations. Verify transcriptions and input values before accepting.

## What the assistant can see

[vision.ts](../apps/web/src/editor/vision.ts) converts attached drawings and local photos to bounded JPEG previews in the browser. The editor uses the same block map for the visual and text parts. The writer’s crop is applied before encoding. The request includes no original files, image metadata, Excalidraw scene JSON or external image URLs. Cursor context and reference documents remain text-only. Equations are shared as LaTeX.

The **Attach** menu offers a snapshot of the editor viewport, an uploaded image or, where available, a browser screen picker. The screen picker stops every track after one frame. The editor snapshot reconstructs the writing surface, so fonts, embedded widgets and overlays can differ. Pasting an image into the composer also creates an attachment. Inspect or remove the thumbnail before sending. A snapshot remains available to follow-up messages while attached. Removing it excludes its turns from future requests. Snapshot pixels stay in memory while you close and reopen the same chat. Switching conversations or documents, or reloading the page, clears the snapshot. The chat transcript, including any descriptions, is still saved.

Linked, unreadable and excess images are skipped with a notice on the message so writing tasks can still proceed. A page snapshot is read-only. Use **Attach document for edits** to share the source separately.

The server accepts at most four previews per message, each up to 512,000 bytes encoded. It checks the inline JPEG envelope, block IDs and size separately from the text budget. The same DeepSeek call receives ordered images and their source labels. Vision can make mistakes, especially with handwriting. Confirm the proposed content before accepting it.

## What the assistant remembers

[store.ts](../apps/web/src/editor/store.ts) saves conversations, unsent prompts, suggestions, text attachments and preferences in the browser’s IndexedDB, keyed by document. Revision checks preserve a conflicting chat from another tab as a separate conversation. The model receives a bounded selection of context on each request.

- **Writing.** Opening chat makes no model request. Before the first typed message on a nonempty page without an attachment, the writer chooses whether to share the document. Document attachments follow edits within the same file. A pinned selection stays limited to the same passage as the writer edits elsewhere. A cursor request includes up to 1,200 characters before and 300 after the cursor. A separate read-only reference can include up to 40,000 characters. Attaching a reference still gives the writer a choice about sharing the current document. Removing a cell or passage clears that selection. An explicit choice to send without the document persists across requests.
- **Alternatives.** A request for alternatives can return plain text for a single run or an array of replacement strings for each formatted option. Choosing one builds a local replacement against the same selection and document version without a second model call. Unmatched choices stay in chat.
- **History.** [conversation.ts](../apps/web/src/editor/conversation.ts) includes up to six eligible exchanges, plus document preferences and recent review decisions. Attachment and reference IDs separate contexts, even for identical text. Accepting a generated passage can carry its earlier unattached planning turns forward. Older turns are removed first when the request is too large.
- **Refinement.** The server receives the pending wording and recent decisions. A rejected edit is excluded from the pending candidate. The model can still suggest similar wording again. Opening an old suggestion locally does not authorise sending a detached source.
- **Limits.** [assistant.json](../packages/config/assistant.json) sets the 96 KiB text budget, 16,000-character prompt cap, 5,000-run cap, 8,192 output token limit and 40,000-byte response limit. A large manuscript can require selecting a smaller passage.

## Streaming, safety and recovery

[providerStream.ts](../apps/server/src/providerStream.ts) reads visible content from the provider stream. The server sends newline-delimited JSON to the editor. Answer and review text can appear progressively. The parser keeps reasoning fields out of chat and holds edit content and review notes for validation. Visual requests use JSON mode. If the provider returns plain visual advice, it stays in chat. Plain text is also accepted for a fixed plain draft or read-only chat.

The server rejects malformed edits, duplicate or unknown IDs, empty replacements and newlines inside an existing run. The editor keeps both sides of a cursor insertion intact. A failed or interrupted call leaves the prompt available for a manual retry. There is no automatic repair call.

[Review.tsx](../apps/web/src/editor/Review.tsx) uses ProseMirror decorations for previews. For ordinary edits the editor restricts replacements to eligible paragraph and heading text, skipping inline code and atomic nodes. Protected content can still be present as read-only context if the surrounding document was attached. A local document fingerprint includes formatting and rich blocks so the editor can recognise a restored original after undo. A changed document cannot silently receive an older proposal.

While the model is working, the writer can continue typing. If focus is in the editor or the writer edited another block during the request, an eligible suggestion waits in chat under **Review in editor**. This keeps incoming responses from interrupting text entry. For text corrections and targeted block changes, the browser uses ProseMirror node identity to locate the original blocks in the updated document. It rebuilds the preview and fingerprint against the latest revision only when every target is intact and unambiguous. Changes inside a targeted block, cursor insertions, moves and unanchored drafts require a fresh proposal if the document changes. The same text appearing elsewhere never qualifies as a match.

The harness cannot verify facts, browse, retrieve unrelated documents, or guarantee that a rewrite preserves meaning. The model can misinterpret indirect requests or choose an unintended target within the authorized scope. The most useful distinction when debugging is whether the request chose the wrong action, the model produced poor writing, or validation prevented an unsafe change.

## Verification

Run `bun test` from `apps/server` for controlled provider and stream tests. From the repository root, `pnpm check-types` checks both applications. The browser suites in [shipping.spec.ts](../apps/web/tests/shipping.spec.ts), [tables.spec.ts](../apps/web/tests/tables.spec.ts), [vision.spec.ts](../apps/web/tests/vision.spec.ts), [assistant.spec.ts](../apps/web/tests/assistant.spec.ts), [structure.spec.ts](../apps/web/tests/structure.spec.ts) and [conversation.spec.ts](../apps/web/tests/conversation.spec.ts) exercise review, context, undo and failure handling with controlled responses. Live checks require an OpenCode Go key and consume provider quota.
