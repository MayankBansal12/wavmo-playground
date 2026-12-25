import sync from "@convex-dev/prosemirror-sync/convex.config";
import { defineApp } from "convex/server";

const app = defineApp();
app.use(sync);
export default app;
