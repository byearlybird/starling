export { ORPCError } from "@orpc/client";
export { createAccountKey, MIN_PASSWORD_LENGTH } from "@starling/account-key";
export type { Login, NewAccount } from "@starling/account-key";
export type { User } from "@starling/contract/auth";
export { createAccount, OtherAccountError } from "./account";
export type {
  Account,
  AccountOptions,
  AppData,
  DataHandle,
  LoginChange,
  Session,
  SyncedFile,
} from "./account";
export { describeError } from "./describe-error";
export { createStarlingClient } from "./starling-client";
export type { Handles, StarlingClient, StarlingClientOptions } from "./starling-client";
export { LOCAL } from "./data-target";
export type { AccountTarget, DataTarget, LocalTarget } from "./data-target";
