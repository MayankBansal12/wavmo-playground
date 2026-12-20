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

**AI assistant** opens a conversation for the current file. Its messages and unsent prompt are stored in the browser. Opening the panel does not contact the server. Opening the assistant with text selected attaches that passage to a fresh prompt. **Ask about selection** attaches it directly. The quote stays fixed until you remove it or choose **Use new selection**. Choose **Attach document** to include the whole draft. Suggestions can attach context too. Only pressing Send or Enter submits the prompt, session ID and any attached text. Responses stay in the panel. They never replace the draft.

The panel uses `POST /api/chat` on the existing server in `apps/server`. Next.js proxies requests to `INTERNAL_API_URL` (default `http://127.0.0.1:8000`). Set `NEXT_PUBLIC_API_URL` for a separate public endpoint. When chat is unavailable, the prompt stays editable.

Copy the example file and set your values:

```bash
cp apps/server/.env.example apps/server/.env
```

Server variables:

```env
OPENCODE_API_KEY=your_opencode_go_api_key
OPENCODE_API_BASE_URL=https://opencode.ai/zen/go/v1
OPENCODE_MODEL=minimax-m3
PORT=8000
CORS_ORIGIN=http://localhost:3001

# Rate limiting (see "Rate Limiting" section below)
REDIS_URL=redis://default:password@host:port
RATE_LIMIT_DEFAULT=5
RATE_LIMIT_WINDOW_SECONDS=86400
RATE_LIMIT_BYPASS_DEFAULT_LIMIT=200
```

`OPENCODE_MODEL` selects the model for all LLM tasks (default: `minimax-m3`).
Restart the server after changing it. The previous per-task `OPENCODE_MODEL_*`
variables are no longer used; replace them with this single setting. Failed
requests retry once using the same model.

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
- **Orchestration**: LangGraph for workflow management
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
