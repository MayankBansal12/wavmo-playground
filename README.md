# Inkwrite

With cloud access configured, **Start writing** opens [Documents](http://localhost:3001/docs). Sign in to create a private document or open one someone shared with you. **Write on this device** opens the [local editor](http://localhost:3001/playground) and resumes your last local document. Local documents stay in this browser. Inkwrite doesn't upload them when you sign in.

## Run the editor

Use Node.js 22 and pnpm 10.10.0. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm run dev:web
```

Open [Inkwrite](http://localhost:3001). The web package prepares local drawing and export fonts on installation. Without cloud configuration the landing page opens the local editor directly. Local writing and file management work without an API key or the optional chat service.

## Cloud documents

For a shared preview behind a proxy that blocks the Next.js hot reload socket, run `pnpm --filter web build` then `pnpm --filter web start -p 3017` with the registered preview origin. This serves a compiled preview against the configured development services. Rebuild after changing the code.

From `apps/web`, run `pnpm exec convex dev` and choose the intended development project. The managed WorkOS integration in `convex.json` configures the local callback and writes development settings to the ignored `.env.local`. Check the variable names in `.env.example`. If absent, set `WORKOS_COOKIE_PASSWORD` to a randomly generated secret of at least 32 characters. Keep the cookie secret, WorkOS API key and mail credentials on the server. Restart Next after changing the environment.

In the WorkOS authentication dashboard, enable Google, GitHub, Apple and [Magic Auth](https://workos.com/docs/authkit/magic-auth). Disable email passwords and leave MFA off. The same screen handles first sign-up and return visits. Use the origin registered for the callback, including the hostname and port, for the entire login flow. For a hosted deployment configure the HTTPS callback at `/callback`, the homepage, sign-out redirect and allowed origin in WorkOS. Set `NEXT_PUBLIC_WORKOS_REDIRECT_URI` to that callback before building.

Google and Apple appear together. GitHub is under **More options**. The [default Google client for WorkOS staging](https://workos.com/docs/integrations/google-oauth) uses WorkOS branding. For Inkwrite branding, configure the Google OAuth app and its consent screen in Google Cloud and enter its credentials in WorkOS.

The default email contains a one-time code. To send a same-browser link and code together, configure a verified Resend sender and the two optional mail variables in `.env.example`, then disable WorkOS delivery of the default Magic Auth message to avoid duplicates. Keep Magic Auth itself enabled. The custom link requires confirmation in the initiating browser. Use the code when reading mail on a different device.

- Everyone starts with a personal library. Begin with a blank page or a Journal, Research or Engineering example. Choose **Profile** in the account menu to edit your name and avatar. Create a workspace from the account menu. Once you belong to multiple workspaces, switch between them in the header. Invitations appear in the recipient's library when they sign in with the verified address.
- **Share** grants access by verified email, workspace or a link that requires sign-in. Copy the link to send it. Inkwrite doesn't automatically email document or workspace invitations. The strongest applicable permission wins. A viewer sees the current document and discussion. Commenters can post, reply and resolve threads. Editors can also edit, rename, see earlier versions and restore them. Only the owner manages access.
- Team documents start private. Removing someone ends their team access and moves documents they own into their personal library with workspace sharing off. Independent email and link permissions remain in effect. Stars, folders and archiving are personal.
- Open a cloud document while online. Edits are batched in 320 ms windows. During a disconnect you can keep writing in that tab. Keep it open until the reconnecting and saving indicators disappear. Uploads and opening cloud documents require a connection. Pending edits are backed up in browser local storage per account, document and editing session, subject to available space. On reopening after closing a tab offline, or after a conflicting restore, use **Review draft** to recover text or save a JSON copy. Recovery never silently overwrites shared content. Clearing site data removes these drafts.
- Convex stores uploaded images separately. Each image is limited to 5 MB. The serialized manuscript, including inline drawing data, is limited to 950,000 bytes. Coordinate edits to the same drawing, which is saved as a single block. Open **Document menu → Version history** to compare changes and restore an earlier manuscript for everyone. The timeline groups consecutive edits by the same writer for up to two minutes. Switching authors or replacing the entire document starts a separate entry. Colours identify contributors, underlines show additions and strikethrough shows deletions. Compare any two loaded entries in chronological order. Use **View selected version** to check layout and formatting before restoring. A matching version needs no restore. If a collaborator saves first, review the new version and confirm again. You can undo a restore immediately. After another writer edits, use history to review what changed before restoring again.
- Convex keeps the live sync snapshot and recent steps for opening documents. Each accepted batch also saves authenticated author metadata and reversible ProseMirror edits, including deleted content. There is no fixed count limit for these entries. Opening very old versions requires replaying more edits. Existing snapshot files remain available as earlier checkpoints without author labels. Viewers and commenters cannot access this history. Granting edit access includes access to deleted content.

The Convex functions live in `apps/web/convex` and the signed-in interface lives in `apps/web/src/cloud`. Run `pnpm --filter web test:cloud` for isolated permission, synchronization, recovery and sign-in tests. The browser suite compares the server's ProseMirror schema with the editor. Update both when adding blocks or marks.

For an opt-in two-browser check, start the app on port 3001 with a **development** Convex deployment and a WorkOS **test** environment with Magic Auth enabled. Run `pnpm --filter web test:cloud:live`. It uses isolated synthetic users and test sessions, exercises templates, profiles, access levels, collaboration, revocation, batching and offline recovery, and deletes the temporary WorkOS users afterward. The synthetic workspace and documents remain in the development database. This check does not test inbox delivery or social provider consent.

## Local documents

Use the grid button to open **All documents**. On a phone, the grid is in the top bar. Create a document with **New document** or open an editable copy of a Journal, Research or Engineering example. Choose the current document again or press Escape to return to the editor.

- Search names, document text, formulas and diagram labels. Press Enter to open the first match or use the arrow keys to choose another. Use the list button to switch between thumbnails and rows.
- Use the menu on each card to rename, star, duplicate or archive a document. **Move to folder** accepts an existing folder or a new name. Folders appear while they contain active documents. Archived documents can be restored.
- The first line supplies the title until you rename the document. Clear the custom name to return to automatic titles.
- **New document** leaves the current file intact. **Clear document** empties the current file after confirmation and keeps a copy in Version history.

Open [Documents](http://localhost:3001/playground?workspace=documents) for the centered library or [write alongside Ink](http://localhost:3001/playground?chat=open). Phones open the assistant over the document.

## Writing

- Select text to change its style. **Format** pins the controls. **Page** adjusts writing preferences on this device.
- Choose **Journal entry** on a blank page to start with a dated heading and an empty paragraph.
- Type `/` for blocks or `/draw` for a sketch. Click a diagram to edit it in place. Click back into a paragraph to keep writing. Escape clears a selected shape first. With no shape selected, Escape closes the canvas.
- Type `/table` for an editable grid, or paste rectangular spreadsheet data, CSV or an HTML table. Tab moves between cells. The floating controls add rows and columns. The **Table** menu toggles headers and removes rows, columns or the table.
- Paste Markdown headings, lists and pipe tables on an empty paragraph to turn them into editable blocks. Use Ctrl/Command+Shift+V to keep plain text.
- **Outline** navigates headings and moves sections, including their nested content. **Back to passage** returns to your earlier selection.
- Ctrl/Command+F opens search and replacement. Search includes diagram labels and formula source. Replace edits prose and code, leaving drawings and equations intact. When a word also occurs inside longer words, choose **Include** to replace those matches too. **Keep case** preserves sentence capitals and all-caps terms for lowercase replacements in prose. Ctrl/Command+Shift+Period toggles Focus mode.
- Click the title to rename it. Enter or clicking away saves the name and Escape leaves it unchanged.
- **Print / Save as PDF** in the Inkwrite menu and Ctrl/Command+P print the document without chat or unaccepted changes. Interactive blocks print as placeholders.
- In the Inkwrite menu, **Download HTML** saves a standalone file. **Version history** keeps up to 20 writing checkpoints and copies from before the last 12 drawing edit sessions. Each includes the editable diagrams. Writing checkpoints are taken during substantial edits and before larger cuts. Restoring a copy affects the entire document.
- Use the color menu to set spacing on selected paragraphs. **Page** sets defaults across documents in this browser.

The editor stores each document as structured Tiptap JSON in IndexedDB. Each file has its own save revision, local history, recovery drafts and per-tab reading position. The Inkwrite menu shows save status and version history. Data is local to this browser and site. Clearing site data removes it. The old Markdown playground data and chat history are separate.

## Verify the web app

```sh
pnpm run build:web
pnpm --filter web start --port 3001
# In another terminal, using installed Chrome
pnpm --filter web test
```

The Next.js entry point lives in `apps/web/src/app`. The workspace, editor, drawing tools, HTML export and local storage live in `apps/web/src/editor`. Browser tests live in `apps/web/tests`.

## Writing with blocks

- Type `>` and a space to quote. Enter continues the quote. Enter on an empty paragraph returns to prose. Backspace at the start of a quoted paragraph joins it to the previous one, or removes the quote style from the first paragraph.
- Type `/code` and Enter for a code block. Enter carries indentation forward. Tab indents and Shift+Tab outdents. At the end of the block, three Enters return to writing. Escape also leaves code. Long lines wrap by default. The Wrap button remembers your choice for each block.
- In quotes and code, Shift+Enter adds as many line breaks as you need. Ctrl+Enter or ⌘+Enter goes straight to prose. Backspace at the beginning of the next nonempty paragraph offers a second press to join it to the block. Delete across a prose boundary gives the same option in either direction. Code accepts plain text only.
- In prose, Tab inserts a tab and Shift+Tab removes an indent. At the boundary beside a picture, Tab focuses that picture. Enter opens its controls or a second Tab indents the text. Escape then Tab or Shift+Tab leaves the writing surface.
- Paste, drop or use `/image`. Select a picture to pick a width, align it or crop it. Drag the sides or corners to scale proportionally. Drag the top or bottom edge, or type a pixel height, to reframe at the current width without stretching. Choose Restore automatic height to return to the previous crop. Double-click opens crop directly. Drag inside the frame to move the crop. Click back into the text to continue writing. Each gesture can be undone. Reset restores the imported image. HTML downloads flatten crops to still images so hidden pixels stay out of the file.

## Optional agent server

**Ask Ink** opens the current file’s conversation. Messages, drafts and saved suggestions live in this browser. Opening the panel does not contact the server. Use **Conversations and preferences** to start a fresh chat, return to an earlier one or set writing preferences for this document.

- On a nonempty page, the first typed request without context asks whether to include the document. **Send without text** keeps it out of that conversation until you attach it. **Attach → Attach document** follows the current draft as you edit. Inspect the attachment by clicking its label, or remove it with ×.
- Attached writing includes previews of its drawings and local photos. To share a screenshot separately, open **Attach** or paste an image into the message. Select the thumbnail to preview it. Remove it with × to stop sharing it on follow-ups.
- **Ask about selection** pins just the passage. Try “Give me three alternatives” on a selected sentence, then **Use this** to preview one in place. **Attach → Reference another document** adds a read-only snapshot of its saved text (up to 40,000 characters).
- Sending or regenerating includes the prompt, conversation ID, preferences, a map of authorized blocks and text runs, and up to six recent turns with the same context. These can include accepted and rejected edits. After accepting a new draft, earlier planning messages from the same chat without any attachment can follow the new passage. Older history drops out first if the request is too large. Refining also includes the pending suggestion. Starting another chat clears the conversation context and keeps the file’s preferences.
- Questions and brainstorming get answers in chat. Reviews can include comments that jump to an exact phrase. **Fix this** opens a proposed change for that phrase when the feedback is actionable. Proofreading proposes minimal corrections. For a rewrite, try **Tighten this passage** or **Tighten this draft**.
- On a blank page, choose a starter and type your topic. Switching starters leaves your input alone. **Sketch an outline** and **Talk through an idea** start in chat. **Add to document** previews the answer locally. **Write a first draft** opens a formatted preview on the page. On an existing document, quick actions such as **Proofread** run immediately on the attached passage or draft.
- A first draft previews on a blank page or at the end of existing writing. With the document attached, ask for new material at a specific section. **Continue writing at cursor** attaches up to 1,200 characters before and 300 after the cursor in a paragraph. A whole document stays attached after acceptance. If the document was not shared, accepting a draft pins just the new passage for follow-ups. Editing the document yourself clears this automatic attachment.
- **Shorter**, **More natural** and **Try again** send a refinement immediately. You can also type a follow-up. Use **Preview this version** to switch suggestions before accepting. On phones, **Refine** opens chat over the review.
- Review shows additions in green and strikes through the words they replace. A short explanation stays in chat when available. Use the eye icon to see the original and the sparkle to switch back. A blank page has no original to compare.
- Click a change to select it, or use the arrows. On phones, tap a highlight or the change count to open individual controls. The checkmark applies one change and the cross rejects it. **Undo decision** restores a decision during review. **Accept all** applies the remaining changes in one undoable edit. **Discard all** dismisses the remaining suggestions and keeps anything already accepted. With focus in the review bar, Ctrl/Command+Enter accepts and Escape discards.
- If you return to writing while waiting for a response, choose **Review in editor** when you are ready. Each suggestion keeps a read-only comparison under **View changes**. **Review again** reopens unapplied edits when the source matches, including after undo restores the original. Newer writing stays protected. **Resume review** restores only undecided edits. Reviewing a detached source stays local until you explicitly reattach it. If another tab has already saved a newer conversation, your copy is saved separately in Conversations.
- Select prose and choose **Turn into a table**, or attach a screenshot and ask for an editable table. In a table, click **Ask** to share that grid, or select cells first to share just those cells. Try “Sort by quantity, highest first, and show each row’s percentage of the total.” Review the changes before accepting. Totals, averages and shares are calculated once in the editor. Ask for a new calculation after changing values.
- **Visualize this passage** adds an editable Mermaid diagram below the selection. Accept it and click the drawing to edit shapes in Excalidraw. Try “Move it before the example” while reviewing, or “Add a step to the flowchart” after accepting.
- Ask for structured writing with inline or display equations, code examples, headings, lists, checklists, quotes and dividers. Try “Turn this passage into a checklist” or “Make this a centered heading and highlight June in mint.” Review a structured suggestion as a unit and undo it in one step.
- Ordinary edits protect rich blocks. The assistant can revise an isolated equation, code block or generated diagram. Manually changed drawings remain protected.

Draft previews flag missed word limits such as **under 100 words**. If you ask the assistant not to invent details, the preview reminds you to check the draft against your source. The assistant cannot browse the web or independently verify current facts.

Ask for feedback only to keep a response read-only, or ask for an explanation alongside a rewrite. A request to remove a whole block is limited to plain unmarked paragraphs or headings.

The editor and server use a shared 96 KiB UTF-8 text budget, including space for span IDs, and a 16,000-character prompt limit. Proposed output is limited to 40,000 bytes and 8,192 model tokens. A shorter passage can help with long or heavily formatted documents. The server rejects invalid and oversized requests before calling the model. A request can also include up to four JPEG previews of up to 512,000 encoded bytes each. Inkwrite imposes no per-IP message cap. Provider usage limits still apply. Protect the API and its web proxy with access controls before public deployment.

The panel uses `POST /api/chat` on the existing server in `apps/server`. Next.js proxies requests to `INTERNAL_API_URL` (default `http://127.0.0.1:8000`). Set `NEXT_PUBLIC_API_URL` for a separate public endpoint. When chat is unavailable, the prompt stays editable.

Copy the example file and set your values:

```bash
cp apps/server/.env.example apps/server/.env
```

Server variables:

```env
OPENCODE_API_KEY=your_opencode_go_api_key
OPENCODE_API_BASE_URL=https://opencode.ai/zen/go/v1
PORT=8000
CORS_ORIGIN=http://localhost:3001
```

All writing tasks use **DeepSeek V4.1 Flash** through OpenCode Go (`deepseek-v4.1-flash`). Each valid model request makes one call. There is no fallback model or environment override. See [How the writing assistant works](docs/writing-assistant.md) for the request, memory and review logic.

The server limits the permitted response types using the active cursor, pending suggestion, editable spans and the request. Explicit questions and feedback stay in chat. A first draft or a new section gets a prose preview, and the server supplies the destination for a single-span correction. For an insertion between two pieces of text, the server verifies both sides and extracts only the new words. Ambiguous prompts can still rely on the model to choose among permitted actions. Invalid proposals are rejected without a second model call. The editor requests a newline-delimited JSON stream. Answers and feedback can appear as they arrive. Suggestions appear only after validation. Clients can still request a single JSON response. A failed request leaves the prompt available for manual retry. Run `bun test` in `apps/server` for provider fixture tests.

Run `pnpm run dev:server` to start the optional backend with Bun.

## Available Scripts

- `pnpm run dev`: Start all applications in development mode
- `pnpm run build`: Build all applications for production
- `pnpm run build:web`: Build only the web application
- `pnpm run build:server`: Build only the server
- `pnpm run dev:web`: Start only the web application
- `pnpm run dev:server`: Start only the server
- `pnpm run check-types`: Check TypeScript types across all apps
- `pnpm run check`: Run Biome formatting and linting

## Technology Stack

- **Frontend**: Next.js, React, TypeScript, Tailwind CSS
- **Backend**: Bun.js, Fastify
- **Assistant**: DeepSeek V4.1 Flash on OpenCode Go with validated responses
- **Code Quality**: Biome for linting and formatting

## Contributing

This project uses Biome for code formatting and linting. Before committing, run:

```bash
pnpm run check
```

This will automatically format and lint your code.
