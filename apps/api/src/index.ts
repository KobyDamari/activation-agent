import { Hono } from "hono";
import { cors } from "hono/cors";

// Vercel serves this file's default export (spec section 8).
const app = new Hono();

/** The web page's origin. When it is not set, no website may call the API. */
const webOrigin = () => process.env.WEB_ORIGIN?.replace(/\/$/, "");

// Browsers name the calling site in Origin. CORS alone only hides the response, so
// refuse the request before it has any effect. This is not authentication: a script
// can send any Origin, or none.
app.use(async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin !== undefined && origin !== webOrigin()) {
    return c.json({ error: "origin_not_allowed" }, 403);
  }
  return next();
});

app.use(cors({ origin: () => webOrigin() }));

app.get("/health", (c) => c.json({ status: "ok" }));

export default app;
