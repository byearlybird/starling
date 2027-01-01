# @byearlybird/starling-server

Runs [Starling](https://github.com/byearlybird/starling), a backend-as-a-service in a box, inside an app's own [Bun](https://bun.com) server or [Cloudflare Worker](https://developers.cloudflare.com/workers/).

## On Bun

Needs Bun 1.5 or later.

```ts
import { createStarling } from "@byearlybird/starling-server";
import { dashboard } from "@byearlybird/starling-server/dashboard";
import { sqlite } from "@byearlybird/starling-server/bun-sqlite";
import index from "./index.html";

const starling = createStarling({
  store: sqlite({ path: "data" }),
  adminPassword: process.env.ADMIN_PASSWORD!, // at least 12 characters
});

Bun.serve({
  routes: {
    "/*": index,
    ...dashboard, // at /admin
    "/api/*": starling.handle,
  },
});
```

The page then uses [`@byearlybird/starling-client`](https://github.com/byearlybird/starling/tree/main/packages/starling-client) without a `url`, as Starling is at its own address.

- **Starling needs `/api`, and the dashboard `/admin`.** Neither can be moved.
- **The dashboard is optional.** Without it, users can't reset a forgotten password, as the page for that is part of it.
- **Serve it over HTTPS.** In development, without it, pass `secureCookie: false`.
- **Behind a reverse proxy, set `trustProxy`** to the header that holds the client's address, such as `x-real-ip`. Otherwise all clients share one rate limit.
- **Keep the `sqlite` path on a disk that lasts.** It holds every account and database. Only one process may use it.
- **If you bundle your server,** mark this package as external, as it reads the dashboard's files from its own folder.

## On Cloudflare

```ts
import { defineStarling } from "@byearlybird/starling-server/cloudflare";

const starling = defineStarling((env: Env) => ({
  adminPassword: env.ADMIN_PASSWORD, // at least 12 characters
}));

export const { StarlingAccounts, StarlingDatabase } = starling;

export default {
  fetch(req: Request, env: Env) {
    const { pathname } = new URL(req.url);
    return pathname.startsWith("/api/")
      ? starling.handle(req)
      : env.ASSETS.fetch(req);
  },
};
```

```jsonc
// wrangler.jsonc
{
  "compatibility_date": "2026-12-17", // or later
  "compatibility_flags": ["nodejs_compat"],
  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": ["StarlingAccounts", "StarlingDatabase"],
    },
  ],
}
```

- **Keep both class names.** Starling finds its objects by them, and Cloudflare finds their data. `StarlingAccounts` holds every account, and there's a `StarlingDatabase` for each database that a user syncs.
- **There's no dashboard yet,** so nobody can reset a forgotten password.

## In your own routes

The app sends the user's token as `Authorization: Bearer <token>`, and a route reads who they are and what they've synced:

```ts
const user = await starling.authenticate(req); // null without a good token
if (!user) return new Response(null, { status: 401 });

const collections = await starling.readDatabase(user.id, "notes"); // null if they have none
```

- **A private field is still encrypted,** as only the user's devices hold its key.
- **A route can't write to a database.** Only a device can, by syncing.
