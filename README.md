# Wavmo

Choose **Start writing** on the landing page to open the [playground](http://localhost:3001/playground). It starts with the editable **Welcome to Wavmo** sample and resumes your last document on return. Begin typing, start a dated entry, draw inline or open the document library. Writing and file management work without the optional chat service.

## Run the editor

Use Node.js 22 and pnpm 10.10.0. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm run dev:web
```

Open [Wavmo](http://localhost:3001). The web package prepares the local drawing fonts and embedded export fonts on installation. No API key is needed.

## Documents

Use the grid button to open **All documents**. On a phone, the grid is in the top bar. Create a document with **New document** or open an editable copy of a Journal, Research or Engineering example. Choose the current document again or press Escape to return to the editor.

- Search names, document text, formulas and diagram labels. Press Enter to open the first match or use the arrow keys to choose another. Use the list button to switch between thumbnails and rows.
- Use the menu on each card to rename, star, duplicate or archive a document. **Move to folder** accepts an existing folder or a new name. Folders appear while they contain active documents. Archived documents can be restored.
- The first line supplies the title until you rename the document. Clear the custom name to return to automatic titles.
- **New document** leaves the current file intact. **Clear document** empties the current file after confirmation and keeps a copy in Version history.

Open [Documents](http://localhost:3001/playground?workspace=documents) for the centered library or [write alongside the AI assistant](http://localhost:3001/playground?chat=open). Phones open the assistant over the document.

## Writing

- Select text to change its style. **Format** pins the controls. **Page** adjusts writing preferences on this device.
- Choose **Journal entry** on a blank page to start with a dated heading and an empty paragraph.
- Type `/` for blocks or `/draw` for a sketch. Click a diagram to edit it in place. Click back into a paragraph to keep writing. Escape clears a selected shape first. With no shape selected, Escape closes the canvas.
- **Outline** navigates headings and moves sections, including their nested content. **Back to passage** returns to your earlier selection.
- Ctrl/Command+F opens search and replacement. Search includes diagram labels and formula source. Replace edits prose and code, leaving drawings and equations intact. When a word also occurs inside longer words, choose **Include** to replace those matches too. **Keep case** preserves sentence capitals and all-caps terms for lowercase replacements in prose. Ctrl/Command+Shift+Period toggles Focus mode.
- Click the title to rename it. Enter or clicking away saves the name and Escape leaves it unchanged.
- In the Wavmo menu, **Download HTML** saves a standalone file. **Version history** keeps up to 20 writing checkpoints and copies from before the last 12 drawing edit sessions. Each includes the editable diagrams. Writing checkpoints are taken during substantial edits and before larger cuts. Restoring a copy affects the entire document.
- Use the color menu to set spacing on selected paragraphs. **Page** sets defaults across documents in this browser.

The editor stores each document as structured Tiptap JSON in IndexedDB. Each file has its own save revision, local history, recovery drafts and per-tab reading position. The Wavmo menu shows save status and version history. Data is local to this browser and site. Clearing site data removes it. The old Markdown playground data and chat history are separate.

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

**AI assistant** opens the current file’s conversation. Messages, drafts and saved suggestions live in this browser. Opening the panel does not contact the server. Use **Conversations and preferences** to start a fresh chat, return to an earlier one or set writing preferences for this document.

- On a nonempty page, the first typed request without context asks whether to include the document. **Send without text** keeps it out of that conversation until you attach it. **Attach document** follows the current draft as you edit. Inspect the attachment by clicking its label, or remove it with ×.
- **Ask about selection** pins just the passage. Try “Give me three alternatives” on a selected sentence, then **Use this** to preview one in place. **Reference another document** adds a read-only snapshot of its saved text (up to 40,000 characters).
- Sending or regenerating includes the prompt, conversation ID, preferences, attached text and editable spans, and up to six recent turns with the same context. These can include accepted and rejected edits. After accepting a new draft, earlier planning messages from the same chat without any attachment can follow the new passage. Older history drops out first if the request is too large. Refining also includes the pending suggestion. Starting another chat clears the conversation context and keeps the file’s preferences.
- Questions and brainstorming get answers in chat. Reviews can include quotes that jump to the exact passage. Proofreading proposes minimal corrections. For a rewrite, try **Tighten this passage** or **Tighten this draft**.
- On a blank page, choose a starter and type your topic. Switching starters leaves your input alone. **Sketch an outline** and **Talk through an idea** stay in chat. **Write a first draft** opens a formatted preview on the page. On an existing document, quick actions such as **Proofread** run immediately on the attached passage or draft.
- A first draft previews on a blank page or at the end of existing writing. **Continue writing at cursor** attaches up to 1,200 characters before and 300 after the cursor in a paragraph. Accepting new writing pins just the inserted text for follow-ups. Editing the document yourself clears this automatic attachment.
- **Shorter**, **More natural** and **Try again** send a refinement immediately. You can also type a follow-up. Use **Preview this version** to switch suggestions before accepting. On phones, **Refine** opens chat over the review.
- Review shows additions in green and strikes through the words they replace. A short explanation stays in chat when available. Use the history icon to see the original and switch back. A blank page has no original to compare.
- Click a change to select it, or use the arrows. On phones, tap a highlight or the change count to open individual controls. The checkmark applies one change and the cross rejects it. **Undo decision** restores a decision during review. **Accept all** applies the remaining changes in one undoable edit. **Discard all** dismisses the remaining suggestions and keeps anything already accepted. With focus in the review bar, Ctrl/Command+Enter accepts and Escape discards.
- Each suggestion keeps a read-only comparison under **View changes**. **Review again** reopens unapplied edits when the source matches, including after undo restores the original. Newer writing stays protected. **Resume review** restores only undecided edits. Reviewing a detached source stays local until you explicitly reattach it. If another tab has already saved a newer conversation, your copy is saved separately in Conversations.
- **Visualize this passage** adds an editable Mermaid diagram below the selection. Accept it and click the drawing to edit shapes in Excalidraw. While reviewing, try **Simplify diagram**.
- Ask for structured writing with inline or display equations, code examples, headings, lists, checklists, quotes and dividers. Try “Turn this passage into a checklist” or “Make this a centered heading and highlight June in mint.” Review a structured suggestion as a unit and undo it in one step.
- Ordinary edits protect rich blocks. The assistant can revise an isolated equation, code block or generated diagram. Manually changed drawings remain protected.

Draft previews flag missed word limits such as **under 100 words**. If you ask the assistant not to invent details, the preview reminds you to check the draft against your source. The assistant cannot browse the web or independently verify current facts.

Ask for feedback only to keep a response read-only, or ask for an explanation alongside a rewrite. Changing paragraph structure or deleting whole spans still requires manual editing.

The editor and server use a shared 96 KiB UTF-8 request budget, including space for span IDs, and a 16,000-character prompt limit. Proposed output is limited to 40,000 bytes and 8,192 model tokens. A shorter passage can help with long or heavily formatted documents. Invalid and oversized inputs are rejected before charging quota.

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

# Rate limiting (see "Rate Limiting" section below)
REDIS_URL=redis://default:password@host:port
RATE_LIMIT_DEFAULT=5
RATE_LIMIT_WINDOW_SECONDS=86400
RATE_LIMIT_BYPASS_DEFAULT_LIMIT=200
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

## Rate Limiting

The chat endpoints (`/api/chat` and `/api/chat/stream/init`) are rate limited per client IP. Limits are stored in Redis under the key `rl:ip:<ip>` as a small JSON blob `{ count, windowStart }` that expires after the window.

**Defaults:** 5 messages per 24h rolling window, anchored at the user's first message of the cycle.

**Configurable via env** (see `apps/server/.env.example`):

- `REDIS_URL` — required. Any Redis-compatible endpoint (Redis Cloud free tier works).
- `RATE_LIMIT_DEFAULT` — default per-IP limit (default `5`).
- `RATE_LIMIT_WINDOW_SECONDS` — window length in seconds (default `86400`).
- `RATE_LIMIT_BYPASS_DEFAULT_LIMIT` — limit used for IPs in the bypass set that don't have a custom limit (default `200`).

**Bypass / elevated users (per-IP override in Redis):**

```bash
# Grant bypass to an IP with a custom limit
SADD rl:bypass:ips 1.2.3.4
SET  rl:bypass:limit:1.2.3.4 500

# Revoke
SREM rl:bypass:ips 1.2.3.4
DEL  rl:bypass:limit:1.2.3.4
```

If an IP is in the `rl:bypass:ips` set but has no `rl:bypass:limit:<ip>` key, it falls back to `RATE_LIMIT_BYPASS_DEFAULT_LIMIT`.

**Failure mode:** if `REDIS_URL` is unset or Redis is unreachable, the server fails closed (returns `503`) rather than allowing unlimited traffic.

**Response on limit hit:** HTTP `429` with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` headers, plus a JSON body:

```json
{
  "error": "rate_limit_exceeded",
  "limit": 5,
  "remaining": 0,
  "resetAt": "2026-06-23T12:34:56.000Z"
}
```

**Read-only quota endpoint:** `GET /api/chat/quota` returns the current `limit`, `remaining`, and `resetAt` for the caller's IP without incrementing the counter. The editor makes no quota request when you open the assistant.
