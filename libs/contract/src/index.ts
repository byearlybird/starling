import { adminContract, resetContract } from "./admin";
import { authContract } from "./auth";
import { syncContract } from "./sync";

export type * from "./admin";
export type * from "./auth";
export * from "./paths";

/** Everything the server answers. */
export const contract = {
  auth: authContract,
  sync: syncContract,
  admin: adminContract,
  reset: resetContract,
};
