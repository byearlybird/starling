import page from "./app/index.html";

/** Routes for `Bun.serve`. The published package has `prebuilt-dashboard.ts` in place of this. */
export const dashboard = { "/admin": page, "/admin/*": page };
