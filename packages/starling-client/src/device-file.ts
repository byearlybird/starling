/**
 * A database's file on this device. Each copy of a user's data that a device makes has an ID of its
 * own, and signing in or out starts a new copy. So a file of an earlier copy is never opened again,
 * and can be deleted whenever no tab has it open.
 */
export type DeviceFile = {
  copyId: string;
  /** The database's key in the app's `databases`, which says what to encrypt. */
  database: string;
  /** The database's name in Starling. */
  name: string;
};

export function pathOf({ copyId, database, name }: DeviceFile): string {
  return `${copyId}.${database}.${name}.starling`;
}

export function parsePath(path: string): DeviceFile | null {
  // The copy's ID and the name hold no dots, so the rest is the database's key.
  const [, copyId, database, name] =
    /^([0-9a-f-]{36})\.(.+)\.([^.]+)\.starling$/.exec(path) ?? [];
  if (!copyId || !database || !name) return null;
  return { copyId, database, name };
}
