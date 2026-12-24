import { afterEach, expect, test } from "bun:test";

const originalFetch = globalThis.fetch;
const originalKey = process.env.OPENCODE_API_KEY;
process.env.OPENCODE_API_KEY = "test-key";
const { runWritingWorkflow } = await import("./network");
if (originalKey === undefined) delete process.env.OPENCODE_API_KEY;
else process.env.OPENCODE_API_KEY = originalKey;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

function fixture(value: unknown, status = 200, finishReason = "stop") {
	const calls: {
		url: string;
		body: { model: string; messages: { role: string; content: string }[] };
	}[] = [];
	globalThis.fetch = (async (url: unknown, init: RequestInit) => {
		calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
		const text = typeof value === "string" ? value : JSON.stringify(value);
		return Response.json(
			{
				choices: [{ message: { content: text }, finish_reason: finishReason }],
			},
			{ status },
		);
	}) as typeof fetch;
	return calls;
}
const request = {
	userPrompt: "Please tighten this",
	currentDocument: "Too many words.",
	editable: ["Too many words."],
};

test("one DeepSeek chat completion returns a direct answer", async () => {
	const answer = { kind: "answer" as const, text: "Yes." };
	const calls = fixture(answer);
	expect(await runWritingWorkflow({ userPrompt: "Is it clear?" })).toEqual(
		answer,
	);
	expect(calls).toHaveLength(1);
	expect(calls[0]?.body.model).toBe("deepseek-v4.1-flash");
	expect(calls[0]?.url.endsWith("/chat/completions")).toBe(true);
	expect(calls[0]?.body.messages.map((m) => m.role)).toEqual([
		"system",
		"user",
	]);
});

test("one call proposes changes only to identified spans", async () => {
	const edit = { kind: "edit" as const, changes: [{ id: 0, text: "Wordy." }] };
	const calls = fixture("```json\n" + JSON.stringify(edit) + "\n```");
	expect(await runWritingWorkflow(request)).toEqual(edit);
	expect(calls).toHaveLength(1);
	expect(JSON.parse(calls[0]!.body.messages.at(-1)!.content).editable).toEqual([
		{ id: 0, text: request.currentDocument },
	]);
});

test("empty, duplicate, unknown and malformed edits never apply", async () => {
	const change = { id: 0, text: "New" };
	for (const changes of [
		[],
		[change, change],
		[{ id: 1, text: "Wrong" }],
		[{ id: 0, text: " " }],
		[{ id: 0, text: "a\nb" }],
	]) {
		fixture({ kind: "edit", changes });
		await expect(runWritingWorkflow(request)).rejects.toThrow();
	}
	fixture("not JSON");
	await expect(runWritingWorkflow(request)).rejects.toThrow();
	fixture({ kind: "edit", changes: [change] });
	await expect(
		runWritingWorkflow({ ...request, editable: [] }),
	).rejects.toThrow();
});

test("unchanged text is an answer, errors are not replayed", async () => {
	fixture({
		kind: "edit",
		changes: [{ id: 0, text: request.currentDocument }],
	});
	expect((await runWritingWorkflow(request)).kind).toBe("answer");
	const calls = fixture("private provider diagnostic", 503);
	await expect(runWritingWorkflow(request)).rejects.toThrow(
		"Assistant provider unavailable",
	);
	expect(calls).toHaveLength(1);
});

test("review, draft and proofreading keep their distinct delivery modes in one call", async () => {
	for (const [prompt, result] of [
		[
			"Review my opening",
			{ kind: "review", text: "The subject is clear. Give one example." },
		],
		[
			"Write a first draft about spring",
			{ kind: "draft", text: "Rain falls.\nBuds open." },
		],
		[
			"Proofread this",
			{ kind: "proofread", changes: [{ id: 0, text: "Too many words!" }] },
		],
	] as const) {
		const calls = fixture(result);
		const response = await runWritingWorkflow({
			...request,
			userPrompt: prompt,
		});
		expect(response.kind).toBe(result.kind);
		expect(JSON.stringify(response)).toEqual(JSON.stringify(result));
		expect(calls).toHaveLength(1);
		expect(calls[0]?.body.model).toBe("deepseek-v4.1-flash");
		const promptBody = JSON.stringify(calls[0]?.body).toLowerCase();
		expect(promptBody.includes("proofread")).toBe(result.kind === "proofread");
		if (result.kind === "draft")
			expect(
				JSON.parse(calls[0]!.body.messages.at(-1)!.content).editable,
			).toEqual([]);
	}
	fixture({ kind: "review", changes: [{ id: 0, text: "do not edit" }] });
	await expect(runWritingWorkflow(request)).rejects.toThrow();
	fixture({ kind: "proofread", changes: [{ id: 1, text: "outside" }] });
	await expect(runWritingWorkflow(request)).rejects.toThrow();
});

test("follow-ups include scoped history, preferences and the uncommitted candidate in one call", async () => {
	const calls = fixture({
		kind: "edit",
		changes: [{ id: 0, text: "Fewer words." }],
	});
	const input = {
		...request,
		history: [
			{
				prompt: "Rewrite this",
				reply: "Far too many words.",
				decisions: ["Rejected a phrase"],
			},
		],
		preferences: "British English",
		reference: "Style guide",
		refining: {
			kind: "edit" as const,
			changes: [{ id: 0, text: "Far too many words." }],
		},
	};
	await runWritingWorkflow(input);
	expect(calls).toHaveLength(1);
	const body = JSON.parse(calls[0]?.body.messages.at(-1)?.content ?? "{}");
	expect(body.history).toEqual(input.history);
	expect(body.refining).toEqual({kind: "edit"});
	expect(body.originalRuns).toEqual([{id: 0, text: request.currentDocument}]);
	expect(body.reference).toBe(input.reference);
	expect(body.preferences).toBe(input.preferences);
});

test("feedback points only to supplied quotes and insertions require a cursor", async () => {
	const note = {
		id: 0,
		quote: "many words",
		comment: "Consider cutting this.",
	};
	fixture({
		kind: "review",
		text: "Clear.",
		notes: [note, { ...note, id: 2 }, { ...note, quote: "invented" }],
	});
	const result = await runWritingWorkflow(request);
	expect("notes" in result && result.notes).toEqual([note]);
	fixture({ kind: "insert", text: " new " });
	await expect(runWritingWorkflow(request)).rejects.toThrow(
		"Missing insertion point",
	);
	fixture({ completed: "A new sentence" });
	expect(
		await runWritingWorkflow({
			userPrompt: "Continue writing from here.",
			cursor: { before: "A", after: "sentence" },
		}),
	).toEqual({ kind: "insert", text: " new " });
});

test("a feedback-only prompt cannot produce a write action", async () => {
	const calls = fixture({
		kind: "edit",
		changes: [{ id: 0, text: "Replace it." }],
	});
	for (const mode of [
		{ readOnly: true },
		{ userPrompt: "Review this. Do not rewrite it." },
	]) {
		const response = await runWritingWorkflow({ ...request, ...mode });
		expect(response.kind).toBe("answer");
	}
	expect(calls).toHaveLength(2);
	const edit = await runWritingWorkflow({
		...request,
		userPrompt: "Rewrite, but do not change the meaning.",
	});
	expect(edit.kind).toBe("edit");
});

test("mixed requests permit a separate explanation, proofreading can't silently change mode", async () => {
	const result = {
		kind: "edit" as const,
		changes: [{ id: 0, text: "Wordy." }],
		explanation: "Cut repetition.",
	};
	const calls = fixture(result);
	expect(
		await runWritingWorkflow({ ...request, userPrompt: "Explain and fix" }),
	).toEqual(result);
	const sent = JSON.parse(calls[0]!.body.messages.at(-1)!.content);
	expect(sent.currentDocument).toBeUndefined();
	expect(sent.layout).toEqual([0]);
	await expect(
		runWritingWorkflow({
			...request,
			refining: { kind: "proofread", changes: result.changes },
		}),
	).rejects.toThrow("proofreading");
});

test("legacy multiline documents work without opening modern edits to newlines", async () => {
	const result = {
		kind: "edit" as const,
		changes: [{ id: 0, text: "One.\nTwo." }],
	};
	fixture(result);
	expect(
		await runWritingWorkflow({
			userPrompt: "Fix",
			currentDocument: "One\nTwo",
		}),
	).toEqual(result);
	await expect(
		runWritingWorkflow({ ...request, editable: ["One\nTwo"] }),
	).rejects.toThrow("Invalid replacement");
});

test("request and response budgets stop oversized writing and count UTF-8 bytes", async () => {
	const calls = fixture({
		kind: "edit",
		changes: [{ id: 0, text: "x".repeat(62000) }],
	});
	await expect(
		runWritingWorkflow({ ...request, currentDocument: "文".repeat(40000) }),
	).rejects.toThrow("Request too large");
	expect(calls).toHaveLength(0);
	await expect(runWritingWorkflow(request)).rejects.toThrow(
		"Response too long",
	);
});

test("only the gap can change in a two-sided continuation", async () => {
	const input = {
		userPrompt: "Continue writing from here.",
		cursor: { before: "As it grew dark,", after: " and walked home." },
	};
	const calls = fixture({
		completed: "As it grew dark, I put on my coat and walked home.",
	});
	expect(await runWritingWorkflow(input)).toEqual({
		kind: "insert",
		text: " I put on my coat",
	});
	expect(calls).toHaveLength(1);
	for (const invalid of [
		{ completed: "As it grew dark, I walked home." },
		{ completed: "It grew dark and walked home." },
		{ text: " he" },
		{ completed: "As it grew dark,⟦GAP⟧ and walked home." },
	]) {
		fixture(invalid);
		await expect(runWritingWorkflow(input)).rejects.toThrow();
	}
});

test("a question with a pinned cursor stays read-only and a continuation cannot replace text", async () => {
	const input = {
		cursor: { before: "In the morning,", after: "" },
		userPrompt: "Continue writing from here.",
	};
	fixture({ text: "the mist lifted." });
	expect(await runWritingWorkflow(input)).toEqual({
		kind: "insert",
		text: " the mist lifted.",
	});
	fixture({ kind: "draft", text: "Another place." });
	await expect(runWritingWorkflow(input)).rejects.toThrow(
		"Unexpected writing action",
	);
	fixture("It sounds reflective.");
	expect(
		await runWritingWorkflow({ ...input, userPrompt: "Does this sound sad?" }),
	).toEqual({ kind: "answer", text: "It sounds reflective." });
});

test("cursor-only edits ask for a passage but a continuation can still be refined", async () => {
	const cursor = { before: "A long road.", after: "" };
	const text = "Attach the paragraph you want to revise.";
	for (const userPrompt of ["Proofread", "Please rewrite this", "Make it shorter"]) {
		const calls = fixture(text);
		expect(await runWritingWorkflow({ cursor, userPrompt })).toEqual({
			kind: "answer",
			text,
		});
		expect(calls[0]!.body.messages[0]!.content).toContain("read-only");
	}
	fixture({ text: "We walk." });
	expect(await runWritingWorkflow({
		cursor,
		userPrompt: "Make it shorter.",
		refining: { kind: "insert", draft: "We walk along it." },
	})).toMatchObject({ kind: "insert", text: " We walk." });
});

test("next section is always new prose even with a previously accepted passage", async () => {
	const input = {
		...request,
		userPrompt: "Now write the second part per our plan.",
		history: [{ prompt: "Outline", reply: "1. Day 2. Night" }],
	};
	const calls = fixture("The stars came out.");
	expect(await runWritingWorkflow(input)).toEqual({
		kind: "draft",
		text: "The stars came out.",
	});
	const data = JSON.parse(calls[0]!.body.messages.at(-1)!.content);
	expect(data.editable).toEqual([]);
	expect(data.currentDocument).toBe(request.currentDocument);
	expect(data.history).toEqual(input.history);
	for (const invalid of [
		'{"text":"Incomplete"',
		{ kind: "insert", text: "Text" },
		{ kind: "edit", changes: [{ id: 0, text: "Text" }] },
	]) {
		fixture(invalid);
		await expect(runWritingWorkflow(input)).rejects.toThrow();
	}
});

test("the server supplies the target and checks mixed requests", async () => {
	fixture({ replacement: "Less.", explanation: "Removed repetition." });
	expect(
		await runWritingWorkflow({ ...request, userPrompt: "Explain and fix" }),
	).toEqual({
		kind: "edit",
		changes: [{ id: 0, text: "Less." }],
		explanation: "Removed repetition.",
	});
	fixture({ replacement: "Less." });
	await expect(
		runWritingWorkflow({ ...request, userPrompt: "Explain and fix" }),
	).rejects.toThrow("Missing explanation");
	expect(
		(
			await runWritingWorkflow({
				...request,
				userPrompt: "Could this be shorter?",
			})
		).kind,
	).toBe("edit");
	expect(
		(await runWritingWorkflow({ ...request, userPrompt: "Proofread" })).kind,
	).toBe("proofread");
	fixture({ kind: "edit", changes: [{ id: 0, text: "No." }] });
	for (const userPrompt of [
		"Why did you change that?",
		"Review this draft",
		"Which sentence is stronger?",
		"Write an outline",
		"Help me outline a piece about AI",
		"Ask me one question at a time to develop this idea — AI",
	]) {
		expect((await runWritingWorkflow({ ...request, userPrompt })).kind).toBe(
			"answer",
		);
	}
});

test("refinements start from remaining changes and preserve other pending runs", async () => {
	const input = {
		userPrompt: "Make the ending warmer.",
		editable: ["Hello ", "Alice."],
		refining: { kind: "edit" as const, changes: [{ id: 0, text: "Hi " }] },
	};
	const calls = fixture({ changes: [{ id: 1, text: "Alice!" }] });
	const result = await runWritingWorkflow(input);
	expect(JSON.parse(calls[0]!.body.messages.at(-1)!.content).editable).toEqual([
		{ id: 0, text: "Hi " },
		{ id: 1, text: "Alice." },
	]);
	expect("changes" in result && result.changes).toEqual([
		{ id: 1, text: "Alice!" },
		{ id: 0, text: "Hi " },
	]);
	fixture({ kind: "draft", text: "Unrelated" });
	await expect(runWritingWorkflow(input)).rejects.toThrow(
		"Unexpected writing action",
	);
});

test("free-form chat without attached text still supports answers and rejects untyped model output", async () => {
	fixture({ kind: "answer", text: "Hi!" });
	expect(await runWritingWorkflow({ userPrompt: "Hello" })).toEqual({
		kind: "answer",
		text: "Hi!",
	});
	fixture("I am a string without a destination.");
	await expect(runWritingWorkflow({ userPrompt: "Hello" })).rejects.toThrow();
});

test("a fixed writing target never streams unvalidated prose or model routing", async () => {
	let count = 0;
	globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
		count++;
		const body = JSON.parse(String(init.body));
		expect(body.stream).toBe(true);
		const raw = "A new paragraph.";
		expect(body.model).toBe("deepseek-v4.1-flash");
		const events = [
			{ choices: [{ delta: { content: raw } }] },
			{ choices: [{ finish_reason: "stop" }] },
		];
		return new Response(
			events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""),
			{ headers: { "Content-Type": "text/event-stream" } },
		);
	}) as typeof fetch;
	const progress: unknown[] = [];
	const result = await runWritingWorkflow(
		{ userPrompt: "Write a first draft about autumn." },
		undefined,
		(event) => progress.push(event),
	);
	expect(progress).toEqual([{ preparing: true }]);
	expect(result).toEqual({ kind: "draft", text: "A new paragraph." });
	expect(count).toBe(1);
});

test("a continuation needs a destination or source, and corrections must stay inside authorized spans", async () => {
	fixture({ kind: "draft", text: "Invented prose" });
	expect(
		(
			await runWritingWorkflow({
				userPrompt: "Continue writing from here.",
				editable: [],
			})
		).kind,
	).toBe("answer");
	await expect(
		runWritingWorkflow({
			...request,
			refining: { kind: "edit", changes: [{ id: 1, text: "Wrong" }] },
		}),
	).rejects.toThrow("Invalid refinement");
});

test("regeneration and continuation never fall back to another model", async () => {
	const calls = fixture({}, 503);
	await expect(
		runWritingWorkflow({
			userPrompt: "Continue writing from here.",
			cursor: { before: "Once upon a time,", after: "" },
			regenerate: true,
		}),
	).rejects.toThrow("Assistant provider unavailable");
	expect(calls).toHaveLength(1);
	expect(calls[0]?.body.model).toBe("deepseek-v4.1-flash");
});

test("a truncated completion cannot become a first draft", async () => {
	fixture("A partial paragraph.", 200, "length");
	await expect(
		runWritingWorkflow({ userPrompt: "Write a short opening about spring." }),
	).rejects.toThrow("Incomplete assistant response");
});

test("proposals ask for a chat summary separately from the writing", async () => {
	for (const [userPrompt, response] of [
		["Write a new article", { text: "# Coffee\n\n1. Order tea\n2. Sit down" }],
		["Rewrite this", { replacement: "Less." }],
		["Proofread this", { replacement: "Too many words!" }],
	] as const) {
		const explanation = "Kept the topic and clarified the wording.";
		const calls = fixture({ ...response, explanation });
		const result = await runWritingWorkflow({ ...request, userPrompt });
		expect(calls).toHaveLength(1);
		expect(calls[0]!.body.messages[0]!.content).toContain("explanation");
		expect(result).toMatchObject({ explanation });
		expect(
			"changes" in result ? result.changes[0]?.text : result.text,
		).not.toContain(explanation);
	}
});

test("selection options stay in chat and choosing an option only replaces the selected words", async () => {
	const input = {
		...request,
		selection: true,
		userPrompt: "This is vague. Give me three options in a friendlier voice.",
	};
	const options = ["Welcome.", "Hi there.", "Come on in."];
	fixture({ kind: "answer", text: "Three alternatives", options });
	expect(await runWritingWorkflow(input)).toMatchObject({ kind: "answer", options });
	fixture({ replacement: options[1] });
	expect(await runWritingWorkflow({ ...input, userPrompt: "Use the second one in its place" })).toMatchObject({
		kind: "edit", changes: [{ id: 0, text: options[1] }],
	});
	fixture({ kind: "draft", text: "Misplaced writing." });
	await expect(runWritingWorkflow({ ...input, userPrompt: "Write a better opening" })).rejects.toThrow();
});

test("a conversational question leaves the review intact", async () => {
	const calls = fixture("Yes, it is clear.");
	const result = await runWritingWorkflow({
		...request,
		userPrompt: "Hmm, is that clear to someone new?",
		refining: { kind: "edit", changes: [{ id: 0, text: "Wordy." }] },
	});
	expect(result.kind).toBe("answer");
	expect(calls[0]!.body.messages[0]!.content).toContain("read-only");
});

test("the cursor never duplicates an echoed multiword opening", async () => {
	const input = { cursor: { before: "We left. By Christmas", after: "" }, userPrompt: "Continue" };
	fixture({ text: "By Christmas the boiler had failed." });
	expect(await runWritingWorkflow(input)).toMatchObject({ kind: "insert", text: " the boiler had failed." });
	fixture({ text: "By Christmases past, it was a success." });
	expect(await runWritingWorkflow(input)).toMatchObject({ text: " By Christmases past, it was a success." });
});

test("formatted alternatives are grouped by option, then by editable run", async () => {
	const options = [["A ", "shop", " opens."], ["Our ", "shop", " is open."]];
	const calls = fixture({ kind: "answer", text: "Two options", options });
	const result = await runWritingWorkflow({
		userPrompt: "Try a couple of versions that are easier to skim",
		selection: true,
		editable: ["The ", "store", " has opened."],
	});
	expect(result).toMatchObject({ kind: "answer", options });
	expect(calls[0]!.body.messages[0]!.content).toContain("exactly 3");
});

test("restoring the original title retains the revised body without repeating the candidate", async () => {
	const editable = ["The original title", "Too many words."];
	const calls = fixture({ changes: [{id: 0, text: editable[0]}] });
	const result = await runWritingWorkflow({
		userPrompt: "Keep the original title.",
		editable,
		refining: {kind: "edit", changes: [{id:0,text:"Revised title"}, {id:1,text:"Wordy."}]},
	});
	const body = JSON.parse(calls[0]!.body.messages[1]!.content);
	expect(body.originalRuns).toEqual(editable.map((text,id)=>({id,text})));
	expect(result).toMatchObject({changes:[{id:1,text:"Wordy."}]});
});

const chart = {type:"diagram" as const,text:"flowchart TD\nA[Draft] --> B[Review]"};
const lesson={
  ...request,editable:["Title","Example","Python"],
  targets:[{type:"h1",content:[0]},{type:"paragraph",content:[1]},{type:"h2",content:[2]}],
};
const proposal=(...ops:unknown[])=>({kind:"proposal",ops});
const insert={op:"insert" as const,after:"b2",blocks:[chart]};

test("one model call can target the middle of the authorized document regardless of phrasing",async()=>{
  const calls=fixture(proposal(insert));
  for(const userPrompt of ["Under the example add a diagram", "Visualize this before Python", "Incluye un diagrama aquí"]) {
    expect(await runWritingWorkflow({...lesson,userPrompt})).toMatchObject(proposal(insert));
  }
  expect(calls).toHaveLength(3);
  const body=JSON.parse(calls[0]!.body.messages[1]!.content);
  expect(body.document).toEqual(lesson.targets.map((item,i)=>({id:"b"+(i+1),...item})));
  expect(body.editable).toEqual(lesson.editable.map((text,id)=>({id,text})));
  expect(body.currentDocument).toBeUndefined();
  expect(calls[0]!.body.messages[0]!.content).toContain("flowchart");
});

test("pending material can be retargeted or discussed without editing",async()=>{
  const refining={kind:"proposal" as const,ops:[insert]};
  const moved=proposal({...insert,after:"b1"});
  const calls=fixture(moved);
  expect(await runWritingWorkflow({...lesson,userPrompt:"Move it above the example",refining})).toMatchObject(moved);
  expect(JSON.parse(calls[0]!.body.messages[1]!.content).refining).toEqual(refining);
  fixture({kind:"answer",text:"It has two steps."});
  expect(await runWritingWorkflow({...lesson,userPrompt:"Why this diagram?",refining})).toMatchObject({kind:"answer"});
});

test("mixed changes can include structure, movement, wording and allowlisted formatting",async()=>{
  const mixed=proposal({op:"format",id:"b1",highlight:"Yellow",bold:true},
    {op:"edit",id:"b2",text:"Example with $x$"},{op:"move",id:"b3",after:"start"});
  fixture(mixed);
  expect(await runWritingWorkflow(lesson)).toMatchObject(mixed);
  for(const invalid of [{ink:"url(bad)"},{bold:true,text:"rewrite"},{heading:4}]) {
    fixture(proposal({op:"format",id:"b1",...invalid}));
    await expect(runWritingWorkflow(lesson)).rejects.toThrow();
  }
});

test("block proposals cannot bypass consent, cursor, read-only or validation limits",async()=>{
  fixture(proposal(insert));
  for(const userPrompt of ["Draw a diagram. Feedback only.","Don't change anything, just comment."]) {
    expect(await runWritingWorkflow({...lesson,userPrompt})).toMatchObject({kind:"answer"});
  }
  const cursor={before:"A",after:"B"};
  await expect(runWritingWorkflow({...lesson,cursor})).rejects.toThrow();
  await expect(runWritingWorkflow({...lesson,targets:[]})).rejects.toThrow();
  fixture(proposal({...insert,after:"cursor"}));
  expect(await runWritingWorkflow({userPrompt:"Add a diagram here",targets:[],cursor})).toMatchObject({kind:"proposal"});
  await expect(runWritingWorkflow(lesson)).rejects.toThrow();
  for(const invalid of [
    {...insert,placement:"replace"},{...insert,blocks:[{type:"html",text:"<script>"}]},
    {...insert,blocks:[{...chart,svg:"<svg>"}]},{...insert,blocks:[]},
    {...insert,blocks:Array(4).fill(chart)}, {...insert,blocks:[{type:"math",text:"x".repeat(2001)}]},
    {...insert,after:"b4"},{op:"replace",id:"b2",to:"b1",blocks:[]},{op:"edit",id:"b0",text:"No"},
  ]) {
    fixture(proposal(invalid));
    await expect(runWritingWorkflow(lesson)).rejects.toThrow();
  }
});

test("new documents and selected drawings have distinct valid targets",async()=>{
  const draft=proposal({...insert,after:"end",blocks:[{type:"markdown",text:"# Publishing"},chart]});
  const calls=fixture(draft);
  expect(await runWritingWorkflow({userPrompt:"Write a lesson",targets:[],reference:"A reference."})).toMatchObject(draft);
  expect(calls).toHaveLength(1);
  const replacement=proposal({op:"replace",id:"b1",blocks:[chart]});
  fixture(replacement);
  expect(await runWritingWorkflow({userPrompt:"Add another step",selection:true,editable:[],
    targets:[{type:"diagram",content:[chart.text]}]})).toMatchObject(replacement);
});

test("outline, critique, proofreading and a direct answer remain available on the same snapshot",async()=>{
  for(const result of [
    {kind:"answer",text:"1. Title"},
    {kind:"review",text:"Be clearer.",notes:[{id:1,quote:"Example",comment:"Give a concrete value."}]},
    {kind:"proofread",changes:[{id:1,text:"Example."}]},
    {kind:"answer",text:"Yes."}
  ]) {
    fixture(result);
    expect(await runWritingWorkflow(lesson)).toMatchObject(result);
  }
});

test("review comments resolve unique quotes without trusting model indices",async()=>{
  fixture({kind:"review",text:"Clarify the ask.",notes:[
    {quote:"Example",comment:"Give a number."},
    {id:1,quote:"Python",comment:"Name the version."},
    {id:"b1",quote:"Title",comment:"Be specific."},
    {quote:"invented",comment:"No."},
  ]});
  const result=await runWritingWorkflow(lesson);
  expect("notes" in result && result.notes?.map(n=>n.id)).toEqual([1,2,0]);
  fixture({kind:"review",text:"Check it.",notes:[{quote:"Title",comment:"Which one?"}]});
  expect(await runWritingWorkflow({...lesson,editable:["Title","Title","Python"]})).toEqual({kind:"review",text:"Check it."});
});

test("only an explicitly blank page collapses a missing block anchor to the empty boundary",async()=>{
  fixture(proposal(insert));
  const input={userPrompt:"Put that outline on the page",targets:[],editable:[""]};
  expect(await runWritingWorkflow({...input,blank:true})).toMatchObject(proposal({...insert,after:"end"}));
  await expect(runWritingWorkflow(input)).rejects.toThrow();
});

test("review shortcuts never offer invented costs, preserve feedback and allow grounded wording",async()=>{
  const quote="Tools can be borrowed or something.";
  const input={...lesson,editable:[quote,"It fixes everything.","Cost: £13."]};
  fixture({kind:"review",text:"Be specific.",notes:[
    {quote,comment:"Which tools?",replacement:"A circular saw will cost $60."},
    {quote:"It fixes everything.",comment:"Qualify this.",replacement:"It could help."},
    {quote:"Cost: £13.",comment:"Make it a sentence.",replacement:"It costs £13."},
  ]});
  const result=await runWritingWorkflow(input);
  expect("notes" in result && result.notes?.map(n=>n.replacement)).toEqual([undefined,"It could help.","It costs £13."]);
});

test("vision uses the same completion and labels pixels without duplicating them in the text",async()=>{
	const {chatRequest}=await import("./network");
	const calls=fixture({kind:"answer",text:"A drawing."});
	const data="data:image/jpeg;base64,/9j/4ADA/9k=";
	const input=chatRequest.parse({
		userPrompt:"What did I draw?",targets:[{type:"protectedDrawing",content:["[Drawing]"]}],
		visuals:[{source:"b1",data},{source:"upload",data}],
	});
	await runWritingWorkflow(input);
	expect(calls).toHaveLength(1);
	const message:unknown=calls[0]!.body.messages[1]!.content;
	expect(message).toEqual([{type:"text",text:expect.any(String)},
		{type:"image_url",image_url:{url:data}},{type:"image_url",image_url:{url:data}}]);
	const text=(message as {text:string}[])[0]!.text;
	expect(JSON.parse(text).visuals).toEqual(["b1","upload"]);
	expect(text).not.toContain("base64");
});

test("visual limits and scope checks reject URLs, hidden targets and duplicate sources",async()=>{
	const {chatRequest,fitsRequest}=await import("./network");
	const data="data:image/jpeg;base64,/9j/4ADA/9k=";
	const visual={source:"b1",data};
	const input={userPrompt:"What is this?",targets:[{type:"image",content:[]}],visuals:[visual]};
	for(const invalid of ["https://invalid.invalid/image.jpg","data:image/svg+xml;base64,/9j/4ADA/9k=",
		"data:image/jpeg;base64,/9j/4ADA","data:image/jpeg;base64,/9j/"+("A".repeat(512000))+"/9k="])
		expect(chatRequest.safeParse({...input,visuals:[{source:"upload",data:invalid}]}).success).toBe(false);
	expect(chatRequest.safeParse({...input,visuals:Array(5).fill(visual)}).success).toBe(false);
	expect(fitsRequest(input)).toBe(true);
	expect(fitsRequest({...input,targets:[]})).toBe(false);
	expect(fitsRequest({...input,targets:[{type:"paragraph",content:[]}]})).toBe(false);
	expect(fitsRequest({...input,cursor:{before:"",after:""}})).toBe(false);
	expect(fitsRequest({...input,visuals:[visual,visual]})).toBe(false);
	expect(fitsRequest({...input,visuals:[{source:"screen",data},{source:"upload",data}]})).toBe(false);
	expect(fitsRequest({...input,editable:["अ".repeat(40000)]})).toBe(false);
});

test("plain visual advice stays in chat and incomplete proposals are never applied",async()=>{
	const input={userPrompt:"Any advice?",targets:[],visuals:[{source:"page",data:"data:image/jpeg;base64,/9j/4ADA/9k="}]};
	const text="Give the drawing more room.";
	const calls=fixture(text);
	expect(await runWritingWorkflow(input)).toEqual({kind:"answer",text});
	expect(calls[0]?.body).toMatchObject({response_format:{type:"json_object"}});
	fixture('{"kind":"proposal","ops":[');
	await expect(runWritingWorkflow(input)).rejects.toThrow();
});

test("one request can create a native table or edit a scoped grid",async()=>{
  const rows=[["Item","Count"],["Pens","12"]];
  const create=proposal({op:"insert",after:"end",blocks:[{type:"table",rows,steps:[{action:"summary",method:"sum",columns:[2]}]}]});
  const calls=fixture(create);
  expect(await runWritingWorkflow({userPrompt:"Make an inventory table",blank:true,targets:[],editable:[""]})).toMatchObject(create);
  expect(calls).toHaveLength(1);
  const edit=proposal({op:"table",id:"b1",steps:[{action:"set",row:1,column:1,text:"7"}]});
  const edits=fixture(edit);
  const target={type:"table",content:[],rows:[["12"]],partial:true};
  expect(await runWritingWorkflow({userPrompt:"Change this to 7",targets:[target],editable:[]})).toMatchObject(edit);
  expect(edits).toHaveLength(1);
  expect(JSON.parse(edits[0]!.body.messages.at(-1)!.content).document).toEqual([{...target,id:"b1"}]);
});

test("table operations reject invalid grids, wrong targets and structural changes to a selection",async()=>{
  const {chatRequest}=await import("./network");
  const input={userPrompt:"Change the table",targets:[{type:"table",rows:[["a","b"]],content:[],partial:true}],editable:[]};
  for(const rows of [[["a"],["b","c"]],[Array(25).fill("a")],Array(100).fill(Array(16).fill("x"))]) {
    expect(chatRequest.safeParse({...input,targets:[{type:"table",content:[],rows}]}).success).toBe(false);
    fixture(proposal({op:"insert",after:"end",blocks:[{type:"table",rows}]}));
    await expect(runWritingWorkflow({...input,targets:[]})).rejects.toThrow();
  }
  for(const step of [{action:"transpose"},{action:"deleteColumn",column:1},{action:"set",row:0,column:1,text:"x"}]) {
    fixture(proposal({op:"table",id:"b1",steps:[step]}));
    await expect(runWritingWorkflow(input)).rejects.toThrow();
  }
  fixture(proposal({op:"table",id:"b1",steps:[{action:"style",bold:true}]}));
  await expect(runWritingWorkflow(lesson)).rejects.toThrow();
  expect(await runWritingWorkflow({...input,readOnly:true})).toMatchObject({kind:"answer"});
});
