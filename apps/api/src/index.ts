import { Hono } from "hono";
import { cors } from "hono/cors";

// Vercel serves this file's default export (spec section 8).
const app = new Hono();

// The API is public and uses no cookies, so any origin may call it. This also
// lets preview deployments of the web page reach it.
app.use(cors());

app.get("/health", (c) => c.json({ status: "ok" }));

export default app;
