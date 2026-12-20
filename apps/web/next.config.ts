import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	typedRoutes: true,
	devIndicators: false,
	allowedDevOrigins: process.env.DEV_ORIGIN_HOST ? [process.env.DEV_ORIGIN_HOST] : [],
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
