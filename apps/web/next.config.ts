import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	typedRoutes: true,
	devIndicators: false,
	allowedDevOrigins: ["127.0.0.1", ...(process.env.DEV_ORIGIN_HOST ? [process.env.DEV_ORIGIN_HOST] : [])],
	experimental: process.env.DEV_ORIGIN_HOST ? {
		serverActions: { allowedOrigins: [process.env.DEV_ORIGIN_HOST] },
	} : {},
	turbopack: {
		rules: {
			"**/@excalidraw/excalidraw/dist/*/chunk-*.js": {
				loaders: [{ loader: "./scripts/drawing-worker.cjs", options: { ttl: 6000 } }],
			},
		},
	},
	async redirects() {
		// Preserve bookmarks from when the workspace lived at the root.
		return ["workspace", "chat"].map(key => ({
			source: "/",
			has: [{ type: "query" as const, key }],
			destination: "/playground",
			permanent: false,
		}));
	},
	// lp-v0's public assets carry a content hash in their names
	// (lp-v0/assets/version.mjs). ":path+" so the /lp-v0 page itself is
	// never matched, only files below it.
	async headers() {
		return [
			{
				source: "/lp-v0/:path+",
				headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
			},
		];
	},
	async rewrites() {
		return [
			{
				source: "/api/:path*",
				destination: `${process.env.INTERNAL_API_URL || "http://127.0.0.1:8000"}/api/:path*`,
			},
		];
	},
};

export default nextConfig;
