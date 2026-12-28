// The device's half of syncing over HTTP. StarlingDB makes each request and reads each reply, and
// knows nothing of how they travel.
import type { SyncReply, SyncRequest } from "@byearlybird/starling-db";
import { dbError } from "./error";

/**
 * Sends each request of a sync. The global `fetch` is one. So is any function that takes these
 * arguments and gives a `Response`, such as the `fetch` of Tauri's HTTP plugin.
 */
export type SyncFetch = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<Response>;

/**
 * For `sync` from `@byearlybird/starling-db`. An error's `code` is "network" if no whole answer came
 * back, and "http" if the server refused the request, which adds its `status`.
 */
export function httpExchange(
  url: string,
  headers: Record<string, string> = {},
  send: SyncFetch = (url, init) => fetch(url, init),
): (request: SyncRequest) => Promise<SyncReply> {
  return async (request) => {
    let response: Response;
    let text: string;
    try {
      response = await send(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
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
