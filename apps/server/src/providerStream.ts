// Only DeepSeek's visible content is writing. Ignore reasoning_content and
// hold suggestions until the complete response passes validation.
export type Progress = { text: string } | { preparing: true };

export async function readModelStream(
	body: ReadableStream<Uint8Array>,
	progress: (event: Progress) => void,
) {
	let buffer = "",
		content = "",
		done = false,
		reported = false;
	let textOffset: number | undefined;
	function line(value: string) {
		if (!value.startsWith("data:")) return;
		const data = value.slice(5).trim();
		if (!data || data === "[DONE]") return;
		const event = JSON.parse(data);
		const choice = event.choices?.[0];
		if (
			event.error ||
			(choice?.finish_reason && choice.finish_reason !== "stop")
		)
			throw new Error("Incomplete assistant response");
		if (choice?.finish_reason === "stop") done = true;
		const delta = choice?.delta?.content;
		if (typeof delta !== "string") return;
		content += delta;
		if (reported) return;
		if (textOffset === undefined) {
			const json = content.trimStart().replace(/^```(?:json)?\s*/i, "");
			if (/^\{\s*"kind"\s*:\s*"(edit|proofread|insert|draft|proposal)"/.test(json)) {
				reported = true;
				progress({ preparing: true });
				return;
			}
			const start =
				/^\{\s*"kind"\s*:\s*"(answer|review)"\s*,\s*"text"\s*:\s*"/.exec(json);
			if (!start) return;
			textOffset = content.length - json.length + start[0].length;
		}
		// Decode only new characters. Leave incomplete escapes for the next
		// token, and stop at the closing quote before any review notes.
		const prefix = /^(?:[^"\\]|\\["\\/bfnrt]|\\u[\da-fA-F]{4})*/.exec(
			content.slice(textOffset),
		)?.[0];
		if (prefix) {
			progress({ text: JSON.parse('"' + prefix + '"') });
			textOffset += prefix.length;
		}
		if (content[textOffset] === '"') reported = true;
	}
	const reader = body.getReader();
	const decoder = new TextDecoder();
	try {
		while (!done) {
			const chunk = await reader.read();
			buffer += decoder.decode(chunk.value, { stream: !chunk.done });
			const lines = buffer.split("\n");
			buffer = lines.pop()!;
			for (const item of lines) line(item);
			if (chunk.done) {
				line(buffer);
				break;
			}
		}
	} finally {
		await reader.cancel().catch(() => {});
	}
	if (!done) throw new Error("Interrupted assistant stream");
	return content;
}
