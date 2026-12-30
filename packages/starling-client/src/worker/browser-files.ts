// StarlingDB lets one tab at a time open a file. So each call takes the file's Web Lock, opens the
// file and closes it: no tab keeps one that another waits for, and a tab that goes away frees its lock.
//
// Keeping files open between calls would need the tabs to ask each other for them, to save about a
// millisecond a call on disk. In a private window it would save more: 15 queries at once on 10,000
// records take 600 ms, not 15.
import { list, open, remove } from "@byearlybird/starling-db/web";
import type { Files } from "./files";

export const browserFiles: Files = {
  use: (file, run) =>
    withLock(file, async () => {
      const db = await open(file);
      try {
        return run(db);
      } finally {
        db.close();
      }
    }),
  list,
  remove: (file) => withLock(file, () => remove(file)),
};

/**
 * Tabs that still run starling-client 0.11 or earlier use the same lock, and keep it until they hear
 * "want" on a channel of the same name. So neither may be renamed. The lock is asked for first, as
 * such a tab looks for who is waiting in case it missed the message.
 */
function withLock<R>(file: string, run: () => Promise<R>): Promise<R> {
  const name = `starlingdb:${file}`;
  const result = navigator.locks.request(name, run);
  const channel = new BroadcastChannel(name);
  channel.postMessage("want");
  channel.close();
  return result;
}
