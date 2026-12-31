// Local server only. Vercel runs index.ts directly.
import { serve } from "@hono/node-server";
import app from "./index.js";

process.env.WEB_ORIGIN ??= "http://localhost:5173";

serve({ fetch: app.fetch, port: 3000 }, ({ port }) => {
  console.log(`API on http://localhost:${port}`);
});
