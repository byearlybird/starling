import { adminContract, resetContract } from "./admin";
import { authContract } from "./auth";
import { syncContract } from "./sync";

export type { Collection, Reset, UserDatabase, UserDetails } from "./admin";
export type {
  AccountKeys,
  Credentials,
  CredentialsChange,
  NewCredentials,
  PasswordKeys,
  Session,
  User,
} from "./auth";
export { DEFAULT_BASE_PATH, SYNC_PATH, type BasePath } from "./paths";

export const contract = {
  auth: authContract,
  sync: syncContract,
  admin: adminContract,
  reset: resetContract,
};
