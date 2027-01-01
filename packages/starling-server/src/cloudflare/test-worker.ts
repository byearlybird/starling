// The app that `cloudflare.test.ts` runs.
import { defineStarling } from "./define-starling";
import { findDatabase } from "./objects";

const starling = defineStarling((env: { ADMIN_PASSWORD: string }) => ({
  adminPassword: env.ADMIN_PASSWORD,
}));

export const { StarlingAccounts, StarlingDatabase } = starling;

export default {
  async fetch(req: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(req.url);
    if (pathname.startsWith("/api/")) return starling.handle(req);
    if (pathname === "/me") {
      const user = await starling.authenticate(req);
      return user ? Response.json(user) : new Response(null, { status: 401 });
    }
    // Syncs past the accounts, as a request that they let through before the user was deleted would.
    const database = findDatabase(searchParams.get("user")!, "notes");
    return Response.json(await database.answerSync({ v: 3 }));
  },
};
