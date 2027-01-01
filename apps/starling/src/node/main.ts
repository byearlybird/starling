import { API_PATH } from "@starling/contract";
import { readFileSync } from "node:fs";
import path from "node:path";
import { serve } from "srvx";
import { staticMiddleware } from "srvx/static";
import { readSettings } from "../settings";
import { openStarling } from "./starling";

const DASHBOARD_DIRECTORY = path.join(import.meta.dirname, "../dashboard");
const dashboard = readFileSync(path.join(DASHBOARD_DIRECTORY, "index.html"));

const { answer } = openStarling(
  readSettings(process.env),
  process.env.DATA_DIRECTORY || "data",
);

serve({
  port: process.env.PORT || 3000,
  middleware: [staticMiddleware({ dir: DASHBOARD_DIRECTORY })],
  // The dashboard is every page that isn't a file or the API.
  fetch: (req) =>
    new URL(req.url).pathname.startsWith(`${API_PATH}/`)
      ? answer(req)
      : new Response(dashboard, { headers: { "content-type": "text/html" } }),
});
