# @byearlybird/starling-server

Runs [Starling](https://github.com/byearlybird/starling), a backend-as-a-service in a box, inside an app's own [Bun](https://bun.com) server. Needs Bun 1.5 or later.

```bash
bun add @byearlybird/starling-server
```

```ts
import { createStarling } from "@byearlybird/starling-server";
import index from "./index.html";

const starling = createStarling({
  dataDir: "data",
  adminPassword: process.env.ADMIN_PASSWORD!, // at least 12 characters
});

Bun.serve({
  routes: {
    "/*": index,
    "/starling/*": starling.handle,
  },
});
```

The page then uses [`@byearlybird/starling-client`](https://github.com/byearlybird/starling/tree/main/packages/starling-client) without a `url`, as Starling is at its own address.

- **The dashboard is at `/starling/admin`.** The auth API is beside it at `/starling/auth`, and sync at `/starling/sync`.
- **To mount it elsewhere, pass `basePath`:** `"/backend"` for a route of `/backend/*`, or `""` for the root, with `fetch: starling.handle`. Give the client the same `basePath`.
- **Serve it over HTTPS.** In development, without it, pass `secureCookie: false`.
- **Behind a reverse proxy, set `trustProxy`** to the header that holds the client's address, such as `x-real-ip`. Otherwise all clients share one rate limit.
- **Keep `dataDir` on a disk that lasts.** It holds every account and database. Only one process may use it.
- **If you bundle your server,** mark this package as external, as it reads the dashboard's files from its own folder.

## In your own routes

The app sends the user's token as `Authorization: Bearer <token>`, and a route reads who they are:

```ts
const user = starling.authenticate(req); // null without a good token
if (!user) return new Response(null, { status: 401 });
```

## Publish it

Raise the version in `package.json`. Merging that to `main` publishes it, then creates its tag and GitHub release. `bun run --filter @byearlybird/starling-server build` makes the package in `dist/`.
