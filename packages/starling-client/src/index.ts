export { createAccountKey, MIN_PASSWORD_LENGTH } from "@starling/account-key";
export type { Login, NewAccount } from "@starling/account-key";
export type { User } from "@starling/contract/auth";
export { OtherAccountError } from "./account";
export type { Account, LoginChange, Session } from "./account";
export { describeError } from "./describe-error";
export { createStarlingClient } from "./starling-client";
export { StarlingError } from "./starling-error";
export type {
  Client,
  Openers,
  StarlingClient,
  StarlingClientOptions,
} from "./starling-client";
