// The device's half of syncing over HTTP. StarlingDB makes each request and reads each reply, and
// knows nothing of how they travel.
import {
  sync,
  type Db,
  type SyncReply,
  type SyncRequest,
} from "@byearlybird/starling-db";
import { dbError } from "./error";

export type SyncFetch = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<Response>;

/**
 * Syncs the database that `use` lends with the server at `url`. Each step is a `use` of its own, so
 * other tabs can have the file while a request is out.
 *
 * An error's `code` is "network" if no whole answer came back, and "http" if the server refused the
 * request, which adds its `status`.
 */
export async function syncOverHttp({
  use: withDatabase,
  url,
  send,
  onChange,
}: {
  use: <R>(run: (db: Db) => R) => Promise<R>;
  url: string;
  send: SyncFetch;
  onChange?: () => void;
}): Promise<void> {
  await sync(
    {
      startSync: () => withDatabase((db) => db.startSync()),
      syncStep: (syncer, reply) =>
        withDatabase((db) => db.syncStep(syncer, reply)),
    },
    httpExchange(url, send),
    { onChange },
  );
}

function httpExchange(
  url: string,
  send: SyncFetch,
): (request: SyncRequest) => Promise<SyncReply> {
  return async (request) => {
    let response: Response;
    let text: string;
    try {
      response = await send(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      text = await response.text();
    } catch (cause) {
      throw dbError(
        "network",
        `the sync request to ${url} did not get an answer`,
        { cause },
      );
    }
    const { status } = response;
    if (!response.ok) {
      throw dbError("http", `sync failed: ${status} ${text}`, { status });
    }
    // StarlingDB checks that it's a reply.
    return JSON.parse(text);
  };
}
