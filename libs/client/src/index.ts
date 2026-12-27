export { ORPCError } from "@orpc/client";
export { createAccountKey, MIN_PASSWORD_LENGTH } from "@sync/account-key";
export type { Login, NewAccount } from "@sync/account-key";
export type { User } from "@sync/contract/auth";
export { connect, OtherAccountError } from "./account";
export type {
  Account,
  AppData,
  Connection,
  ConnectOptions,
  DataHandle,
  LoginChange,
  Session,
  SyncedFile,
} from "./account";
export { LOCAL } from "./data-target";
export type { AccountTarget, DataTarget, LocalTarget } from "./data-target";
