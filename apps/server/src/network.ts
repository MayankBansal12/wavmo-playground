import { randomUUID } from "node:crypto";
import { readModelStream, type Progress } from "./providerStream";
import { blockList, placement } from "./structured";
import { z } from "zod";
import {
	writingTask,
	fixedAction,
	plainDraft,
	instructionsFor,
	withDestination,
	insertionText,
} from "./writingTask";
import limits from "../../../packages/config/assistant.json";

const note = z.strictObject({
	id: z.number().int().nonnegative(),
	quote: z.string().min(1).max(500),
	comment: z.string().trim().min(1).max(1500),
});
export const chatRequest = z.object({
	structure: z.enum(["after","replace"]).optional(),
	blockKind: z.enum(["diagram","math","code"]).optional(),
	keep: z.array(z.string().max(200000)).max(limits.maxSpans).optional(),
	selection: z.boolean().optional(),
	readOnly: z.boolean().optional(),
	referenceTitle: z.string().max(300).optional(),
	history: z
		.array(
			z.object({
				prompt: z.string().max(2000),
				reply: z.string().max(4000),
				outcome: z.string().max(60).optional(),
				decisions: z.array(z.string().max(500)).max(12).optional(),
			}),
		)
		.max(6)
		.optional(),
	preferences: z.string().max(1000).optional(),
	reference: z.string().max(40000).optional(),
	cursor: z
		.object({ before: z.string().max(1500), after: z.string().max(400) })
		.optional(),
	refining: z
		.object({
			kind: z.enum(["draft", "edit", "proofread", "insert", "blocks"]),
			placement: placement.optional(),
			blocks: blockList.optional(),
			draft: z.string().max(limits.maxResponseBytes).optional(),
			changes: z
				.array(
					z.object({
						id: z.number().int().nonnegative(),
						text: z.string().max(limits.maxResponseBytes),
					}),
				)
				.max(limits.maxSpans)
				.optional(),
		})
		.optional(),
	regenerate: z.boolean().optional(),
	userPrompt: z.string().trim().min(1).max(limits.maxPromptChars),
	currentDocument: z.string().max(200000).optional(),
	editable: z.array(z.string().max(200000)).max(limits.maxSpans).optional(),
	sessionId: z
		.string()
		.regex(/^[a-zA-Z0-9_-]{8,128}$/)
		.optional(),
});

export function fitsRequest(input: z.infer<typeof chatRequest>) {
	// Conservatively reserve the per-span JSON key overhead of provider IDs.
	return (
		Buffer.byteLength(JSON.stringify(input)) +
			20 * (input.editable?.length ?? 0) <=
		limits.maxRequestBytes
	);
}

const explanation = z.string().trim().max(1500).optional();
const optionRun = z.string().regex(/^[^\r\n]+$/).refine(text=>!!text.trim());
const resultSchema = z.discriminatedUnion("kind", [
	z.strictObject({kind:z.literal("blocks"),explanation,blocks:blockList}),
	z.strictObject({
		kind: z.literal("insert"),
		explanation,
		text: z.string().refine((t) => !!t.trim()),
	}),
	z.strictObject({
		kind: z.literal("review"),
		text: z.string().trim().min(1),
		notes: z.array(note).max(10).optional(),
	}),
	z.strictObject({
		kind: z.literal("answer"),
		options: z.array(z.union([optionRun,z.array(optionRun).min(1).max(limits.maxSpans)])).min(1).max(8).optional(),
		text: z.string().trim().min(1),
	}),
	z.strictObject({
		kind: z.literal("draft"),
		explanation,
		text: z.string().trim().min(1),
	}),
	z.strictObject({
		kind: z.enum(["edit", "proofread"]),
		explanation,
		changes: z
			.array(
				z.strictObject({
					id: z.number().int().nonnegative(),
					text: z.string().refine((value) => !!value.trim()),
				}),
			)
			.min(1),
	}),
]);

const openCodeEndpoint =
	process.env.OPENCODE_API_BASE_URL || "https://opencode.ai/zen/go/v1";
const openCodeApiKey = process.env.OPENCODE_API_KEY || "";
const openCodeUserAgent = process.env.OPENCODE_USER_AGENT || "wavmo-server/1.0";

// Every writing task uses the same OpenCode Go model, including retries.
const writingModel = "deepseek-v4.1-flash";

const extractTextContent = (content: unknown): string => {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";

	return content
		.map((part) => {
			if (typeof part === "string") return part;
			if (
				typeof part === "object" &&
				part !== null &&
				"type" in part &&
				(part as { type?: string }).type === "text" &&
				"text" in part
			) {
				return String((part as { text: unknown }).text);
			}
			return "";
		})
		.filter(Boolean)
		.join("\n")
		.trim();
};

export async function runWritingWorkflow(
	request: z.infer<typeof chatRequest>,
	signal?: AbortSignal,
	progress?: (event: Progress) => void,
) {
	if (!fitsRequest(request)) throw new Error("Request too large");
	if (!openCodeApiKey) throw new Error("Assistant is not configured");
	const { userPrompt, currentDocument, sessionId = randomUUID() } = request;
	// Older clients send a single plain-text draft without span boundaries.
	const spans = request.editable ?? (currentDocument ? [currentDocument] : []);
	// Represent the surrounding context once. Keep code, equations and
	// punctuation between runs while preserving each editable span's ID.
	const layout: (string | number)[] = [];
	let offset = 0;
	if (currentDocument && spans.length) {
		for (const [id, span] of spans.entries()) {
			const at = currentDocument.indexOf(span, offset);
			if (at < 0) {
				layout.length = 0;
				break;
			}
			if (at > offset) layout.push(currentDocument.slice(offset, at));
			layout.push(id);
			offset = at + span.length;
		}
		if (layout.length && offset < currentDocument.length)
			layout.push(currentDocument.slice(offset));
	}
	const task = writingTask(
		request,
		spans.some((text) => !!text.trim()),
	);
	const action = fixedAction(task);
	const generating = action === "blocks" || action === "draft" || action === "insert";
	// The writer is refining what is on screen. Edit that candidate and
	// compare results to the original spans only after generation.
	const candidate = new Map<number, string>();
	if (!generating && action) {
		for (const change of request.refining?.changes ?? []) {
			if (
				spans[change.id] === undefined ||
				candidate.has(change.id) ||
				!change.text.trim() ||
				/[\r\n]/.test(change.text)
			)
				throw new Error("Invalid refinement");
			candidate.set(change.id, change.text);
		}
	}
	const editable = generating
		? []
		: spans.map((text, id) => candidate.get(id) ?? text);
	const instructions = instructionsFor(task, request, editable.length);
	const user = {
		role: "user",
		content: JSON.stringify({
			history: request.history,
			referenceTitle: request.referenceTitle,
			preferences: request.preferences,
			reference: request.reference,
			cursor: request.cursor
				? request.cursor.before.trim() && request.cursor.after.trim()
					? request.cursor
					: { passage: request.cursor.before + "⟦GAP⟧" + request.cursor.after }
				: undefined,
			// The candidate already occupies editable. Supply the original
			// words once for changed runs so refinements can restore them.
			refining: candidate.size ? {kind:request.refining?.kind} : request.refining,
			originalRuns: candidate.size
				? Array.from(candidate.keys(), id => ({id,text:spans[id]}))
				: undefined,
			regenerate: request.regenerate,
			blockKind: request.blockKind,
			keep: task.placement==="replace"?request.keep:undefined,
			currentDocument:
				!generating && layout.length ? undefined : currentDocument,
			layout: !generating && layout.length ? layout : undefined,
			editable: editable.map((text, id) => ({ id, text })),
			userPrompt,
			output:
				(action === "edit" || action === "proofread") && editable.length === 1
					? "JSON with replacement and explanation"
					: undefined,
		}),
	};
	const response = await fetch(
		openCodeEndpoint.replace(/\/$/, "") + "/chat/completions",
		{
			method: "POST",
			signal: AbortSignal.any([
				AbortSignal.timeout(60000),
				...(signal ? [signal] : []),
			]),
			headers: {
				"Content-Type": "application/json",
				Authorization: "Bearer " + openCodeApiKey,
				"User-Agent": openCodeUserAgent,
				"x-opencode-session": sessionId,
			},
			body: JSON.stringify({
				model: writingModel,
				...(progress ? { stream: true } : {}),
				temperature: request.regenerate ? 0.5 : 0,
				max_tokens: limits.maxOutputTokens,
				messages: [{ role: "system", content: instructions }, user],
			}),
		},
	);
	if (!response.ok) throw new Error("Assistant provider unavailable");
	let content: string;
	if (
		progress &&
		response.body &&
		response.headers.get("content-type")?.includes("text/event-stream")
	) {
		if (action) progress({ preparing: true });
		content = (
			await readModelStream(response.body, action ? () => {} : progress)
		).trim();
	} else {
		const json = (await response.json()) as {
			choices?: Array<{
				message?: { content?: unknown };
				finish_reason?: string;
			}>;
		};
		const choice = json.choices?.[0];
		if (choice?.finish_reason !== "stop")
			throw new Error("Incomplete assistant response");
		content = extractTextContent(choice.message?.content).trim();
	}
	const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(content);
	if (Buffer.byteLength(content) > limits.maxResponseBytes)
		throw new Error("Response too long");
	// Accept unstructured prose only for a fixed plain-text draft or
	// read-only chat. A malformed structured reply must never become an edit.
	const raw = fenced?.[1] ?? content;
	const plain = !fenced && !/^[{[\x60]/.test(content);
	const value =
		plain && plainDraft(task)
			? { kind: "draft", text: content }
			: plain && !task.actions.length
				? { kind: "answer", text: content }
				: JSON.parse(raw);
	const result = resultSchema.parse(
		withDestination(value, task, editable.length, request.cursor),
	);
	if ("changes" in result && !spans.some((text) => text.trim()))
		throw new Error("Invalid replacement");
	if (
		!task.actions.length &&
		result.kind !== "review" &&
		result.kind !== "answer"
	)
		return {
			kind: "answer" as const,
			text: "I couldn't produce feedback without a rewrite. Please try asking about a specific passage.",
		};
	if (result.kind === "review") {
		const notes = result.notes?.filter(({ id, quote }) =>
			editable[id]?.includes(quote),
		);
		return notes?.length
			? { ...result, notes }
			: { kind: result.kind, text: result.text };
	}
	if (result.kind === "answer") return result;
	if (result.kind === "insert" && !request.cursor)
		throw new Error("Missing insertion point");
	if (!task.actions.includes(result.kind)) {
		if (task.actions[0] === "proofread")
			throw new Error("Expected proofreading");
		throw new Error("Unexpected writing action");
	}
	if (task.explain && !result.explanation)
		throw new Error("Missing explanation");
	if (result.kind === "blocks") {
		if (!task.placement || (task.placement === "format") !== (result.blocks[0]?.type === "format"))
			throw new Error("Invalid structure");
		return {...result, placement:task.placement};
	}
	if ("text" in result) {
		if (result.kind === "insert" && request.cursor)
			return { ...result, text: insertionText(result.text, request.cursor) };
		return result;
	}

	const seen = new Set<number>();
	const changes = result.changes.filter(({ id, text }) => {
		const source = spans[id];
		if (
			source === undefined ||
			seen.has(id) ||
			(request.editable && source && /[\r\n]/.test(text))
		)
			throw new Error("Invalid replacement");
		seen.add(id);
		return text !== source;
	});
	// A multi-span refinement may return only the newly revised runs.
	// Keep pending changes to other runs. Rejected runs aren't candidates.
	for (const [id, text] of candidate) {
		if (!seen.has(id) && text !== spans[id]) changes.push({ id, text });
	}
	if (!changes.length)
		return {
			kind: "answer" as const,
			text: candidate.size
				? "I’d keep the original wording. Discard the preview to keep your text."
				: "No changes suggested.",
		};
	return { ...result, changes };
}
