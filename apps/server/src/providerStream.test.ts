import { expect, test } from "bun:test";
import { readModelStream, type Progress } from "./providerStream";

function stream(events: unknown[]) {
	const data = new TextEncoder().encode(
		events
			.map((event) => "data: " + JSON.stringify(event) + "\r\n\r\n")
			.join(""),
	);
	return new ReadableStream<Uint8Array>({
		start(controller) {
			for (let i = 0; i < data.length; i += 3)
				controller.enqueue(data.slice(i, i + 3));
			controller.close();
		},
	});
}
test("streamed answers survive split UTF-8, quotes and partial escapes", async () => {
	const text = 'A “word”\n"two" 🌱';
	const raw = JSON.stringify({ kind: "answer", text });
	const events = Array.from(raw, (token) => ({
		choices: [{ delta: { content: token } }],
	}));
	const parts: Progress[] = [];
	const result = await readModelStream(
		stream([...events, { choices: [{ finish_reason: "stop" }] }]),
		(p) => parts.push(p),
	);
	expect(result).toBe(raw);
	expect(parts.map((p) => ("text" in p ? p.text : "")).join("")).toBe(text);
	expect(parts.length).toBeGreaterThan(1);
});
test("streaming keeps edits and reasoning private until validation, and rejects interruption", async () => {
	const text = JSON.stringify({
		kind: "edit",
		changes: [{ id: 0, text: "new text" }],
	});
	const events = [
		{ choices: [{ delta: { reasoning_content: "hidden" } }] },
		{ choices: [{ delta: { content: text } }] },
	];
	const parts: Progress[] = [];
	const result = await readModelStream(
		stream([...events, { choices: [{ finish_reason: "stop" }] }]),
		(p) => parts.push(p),
	);
	expect(parts).toEqual([{ preparing: true }]);
	expect(result).toBe(text);
	await expect(readModelStream(stream(events), () => {})).rejects.toThrow(
		"Interrupted",
	);
});

test("a review streams only the assessment and holds notes for validation", async () => {
	const parts: Progress[] = [];
	const content = [
		' {"kind":"review","text":"H',
		"ello \\u20",
		'14 there"',
		',"notes":[{"id":0,"quote":"hello","comment":"Feedback"}]}',
	];
	const result = await readModelStream(
		stream([
			...content.map((text) => ({ choices: [{ delta: { content: text } }] })),
			{ choices: [{ finish_reason: "stop" }] },
		]),
		(event) => parts.push(event),
	);
	expect(result).toBe(content.join(""));
	expect(parts).toEqual([
		{ text: "H" },
		{ text: "ello " },
		{ text: "— there" },
	]);
});

test("a non-stop finish cannot release a partial suggestion", async () => {
	await expect(
		readModelStream(
			stream([
				{ choices: [{ delta: { content: "A half-written draft" } }] },
				{ choices: [{ finish_reason: "length" }] },
			]),
			() => {},
		),
	).rejects.toThrow("Incomplete assistant response");
});
