import type { SavedAccount } from "./saved-account";

/** What was made on this device with nobody signed in. It never syncs. */
export type LocalTarget = { readonly kind: "local" };

export type AccountTarget = {
  readonly kind: "account";
  readonly userId: string;
  /** Encrypts the private fields of the account's databases. In base64. */
  readonly accountKey: string;
};

/** Whose files the app shows. Each account has its own, so accounts that share a browser don't share data. */
export type DataTarget = LocalTarget | AccountTarget;

export const LOCAL: LocalTarget = { kind: "local" };

export function targetOf({ user, accountKey }: SavedAccount): AccountTarget {
  return { kind: "account", userId: user.id, accountKey };
}

export function fileName(name: string, target: DataTarget): string {
  return target.kind === "local"
    ? `${name}.starling`
    : `${name}-${target.userId}.starling`;
}
