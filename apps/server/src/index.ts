import fastifyCors from "@fastify/cors";
import { randomUUID } from "crypto";
import "dotenv/config";
import Fastify from "fastify";
import type { Redis } from "ioredis";
import { getClientIp } from "./lib/clientIp";
import { getRedis } from "./lib/redis";
import { buildRateLimit, peekRateLimit } from "./middleware/rateLimit";
import { chatRequest, fitsRequest, runWritingWorkflow } from "./network";

const baseCorsConfig = {
	origin: process.env.CORS_ORIGIN || false,
	methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
	allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
	credentials: true,
	maxAge: 86400,
};

const fastify = Fastify({
	logger: true,
	trustProxy: true,
});

fastify.register(fastifyCors, baseCorsConfig);

const rateLimitOptions = {
	defaultLimit: Number.parseInt(process.env.RATE_LIMIT_DEFAULT || "10", 10),
	windowSeconds: Number.parseInt(
		process.env.RATE_LIMIT_WINDOW_SECONDS || "86400",
		10,
	),
	bypassDefaultLimit: Number.parseInt(
		process.env.RATE_LIMIT_BYPASS_DEFAULT_LIMIT || "200",
		10,
	),
};

const rateLimit = buildRateLimit(rateLimitOptions);

fastify.get("/api/chat/quota", async (request, reply) => {
	let redis: Redis;
	try {
		redis = getRedis();
	} catch (error) {
		request.log.error(
			{ err: error },
			"quota route: REDIS_URL missing, failing closed",
		);
		return reply.status(503).send({
			error: "rate_limit_unavailable",
			message:
				"Rate limiting is temporarily unavailable. Please retry shortly.",
		});
	}

	const ip = getClientIp(request);
	try {
		const info = await peekRateLimit(redis, ip, rateLimitOptions);
		reply.header("X-RateLimit-Limit", String(info.limit));
		reply.header("X-RateLimit-Remaining", String(info.remaining));
		reply.header("X-RateLimit-Reset", String(Math.floor(info.resetAt / 1000)));
		return reply.send({
			limit: info.limit,
			remaining: info.remaining,
			resetAt: new Date(info.resetAt).toISOString(),
		});
	} catch (error) {
		request.log.error({ err: error, ip }, "quota route: redis error");
		return reply.status(503).send({
			error: "rate_limit_unavailable",
			message:
				"Rate limiting is temporarily unavailable. Please retry shortly.",
		});
	}
});

// Validate before charging quota or opening a stream.
fastify.post("/api/chat", async (request, reply) => {
	const input = chatRequest.safeParse(request.body);
	if (!input.success)
		return reply.status(400).send({ error: "Invalid assistant request" });
	if (!fitsRequest(input.data))
		return reply.status(413).send({ error: "Select a shorter passage." });
	await rateLimit(request, reply);
	if (reply.sent) return;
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
		try {
			const result = await runWritingWorkflow(
				input.data,
				controller.signal,
				send,
			);
			send({ result });
		} catch {
			send({ error: true });
		} finally {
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
	} catch {
		// Provider bodies and validation errors can contain private writing.
		request.log.warn("Assistant request failed");
		return reply
			.status(502)
			.send({ error: "Assistant could not complete this request" });
	}
});

// Older clients expect a single final event with the plain-text draft.
const streamQueue = new Map<string, ReturnType<typeof chatRequest.parse>>();
fastify.post(
	"/api/chat/stream/init",

	async (request, reply) => {
		const input = chatRequest.omit({ editable: true }).safeParse(request.body);
		if (!input.success)
			return reply.status(400).send({ error: "Invalid assistant request" });
		if (!fitsRequest(input.data))
			return reply.status(413).send({ error: "Select a shorter passage." });
		await rateLimit(request, reply);
		if (reply.sent) return;
		const streamId = randomUUID();
		streamQueue.set(streamId, input.data);
		setTimeout(() => streamQueue.delete(streamId), 60000).unref();
		return { streamId };
	},
);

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
