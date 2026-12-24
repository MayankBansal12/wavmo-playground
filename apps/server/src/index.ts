import limits from "../../../packages/config/assistant.json";
import fastifyCors from "@fastify/cors";
import { randomUUID } from "crypto";
import "dotenv/config";
import Fastify from "fastify";
import { chatRequest, fitsRequest, runWritingWorkflow } from "./network";

const baseCorsConfig = {
	origin: process.env.CORS_ORIGIN || false,
	methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
	allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
	credentials: true,
	maxAge: 86400,
};

const fastify = Fastify({ logger: true });

fastify.register(fastifyCors, baseCorsConfig);

// Never log provider bodies, validation details, prompts or image data.
function failureCategory(error:unknown) {
	if (error instanceof SyntaxError) return "invalid_json";
	if (!(error instanceof Error)) return "unknown";
	if (error.name==="ZodError") return "invalid_shape";
	if (error.name==="TimeoutError") return "timeout";
	if (error instanceof TypeError || error.message==="Assistant provider unavailable") return "provider";
	return "invalid_response";
}

fastify.post("/api/chat", {
	bodyLimit: limits.maxRequestBytes + limits.maxVisuals * (limits.maxVisualBytes + 128),
}, async (request, reply) => {
	const input = chatRequest.safeParse(request.body);
	if (!input.success)
		return reply.status(400).send({ error: "Invalid assistant request" });
	if (!fitsRequest(input.data))
		return reply.status(413).send({ error: "Select a shorter passage." });
	const controller = new AbortController();
	reply.raw.once("close", () => controller.abort());
	if (request.headers.accept === "application/x-ndjson") {
		for (const [name, value] of Object.entries(reply.getHeaders()))
			if (value !== undefined) reply.raw.setHeader(name, value);
		reply.hijack();
		reply.raw.writeHead(200, {
			"content-type": "application/x-ndjson; charset=utf-8",
			"cache-control": "no-store",
			"x-accel-buffering": "no",
		});
		reply.raw.flushHeaders();
		const send = (event: unknown) => {
			if (!controller.signal.aborted)
				reply.raw.write(JSON.stringify(event) + "\n");
		};
		// Keep the proxy connection open while a long structured reply is validated.
		const heartbeat = setInterval(() => {
			if (!controller.signal.aborted) reply.raw.write("\n");
		}, 10000);
		try {
			const result = await runWritingWorkflow(
				input.data,
				controller.signal,
				send,
			);
			send({ result });
		} catch (error) {
			if (!controller.signal.aborted)
				request.log.warn({category:failureCategory(error)}, "Assistant request failed");
			send({ error: true });
		} finally {
			clearInterval(heartbeat);
			reply.raw.end();
		}
		return;
	}
	try {
		const result = await runWritingWorkflow(input.data, controller.signal);
		if (input.data.editable === undefined)
			return {
				...result,
				finalDocument:
					"changes" in result ? result.changes[0]?.text : result.text,
			};
		return result;
	} catch (error) {
		request.log.warn({category:failureCategory(error)}, "Assistant request failed");
		return reply
			.status(502)
			.send({ error: "Assistant could not complete this request" });
	}
});

// Older clients expect a single final event with the plain-text draft.
const streamQueue = new Map<string, ReturnType<typeof chatRequest.parse>>();
fastify.post("/api/chat/stream/init", async (request, reply) => {
	const input = chatRequest.omit({ editable: true, visuals: true }).safeParse(request.body);
	if (!input.success)
		return reply.status(400).send({ error: "Invalid assistant request" });
	if (!fitsRequest(input.data))
		return reply.status(413).send({ error: "Select a shorter passage." });
	const streamId = randomUUID();
	streamQueue.set(streamId, input.data);
	setTimeout(() => streamQueue.delete(streamId), 60000).unref();
	return { streamId };
});

fastify.get("/api/chat/stream", async (request, reply) => {
	const { streamId } = request.query as { streamId?: string };
	const queued = streamId && streamQueue.get(streamId);
	if (!streamId || !queued)
		return reply.status(404).send({ error: "streamId not found" });
	streamQueue.delete(streamId);
	reply.hijack();
	reply.raw.writeHead(200, {
		"Content-Type": "text/event-stream",
		"Cache-Control": "no-cache",
		"Access-Control-Allow-Origin":
			process.env.CORS_ORIGIN || "http://localhost:3001",
		"Access-Control-Allow-Credentials": "true",
		"X-Accel-Buffering": "no",
	});
	reply.raw.flushHeaders();
	const controller = new AbortController();
	reply.raw.once("close", () => controller.abort());
	function send(event: string, data: unknown) {
		reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
	}
	try {
		const result = await runWritingWorkflow(queued, controller.signal);
		const state =
			result.kind === "answer" || result.kind === "review"
				? {
						plan: { mode: "review" },
						review: {
							issues: [],
							missing_elements: [],
							tone_mismatches: [],
							structural_problems: [],
							suggested_improvements: [result.text],
						},
					}
				: {
						finalDocument:
							"changes" in result ? result.changes[0]?.text : result.text,
					};
		send("final", { ...result, state });
		send("done", {});
	} catch {
		send("agent_error", {
			message: "Assistant could not complete this request",
		});
	}
	reply.raw.end();
});

fastify.get("/health", async () => {
	return "Server is healthy!";
});

const host = "RENDER" in process.env ? "0.0.0.0" : "localhost";
const PORT = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : 8000;
fastify.listen({ host, port: PORT }, (err, address) => {
	if (err) {
		fastify.log.error(err);
		process.exit(1);
	}
	console.log(`Server listening at ${address}`);
});
