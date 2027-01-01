# @byearlybird/starling-server

Runs [Starling](https://github.com/byearlybird/starling), a backend-as-a-service in a box, inside an app's own [Bun](https://bun.com) server. Needs Bun 1.5 or later.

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
    "/api/*": (req, server) =>
      starling.handle(req, { remoteAddress: server.requestIP(req)?.address }),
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
