import { exports } from "cloudflare:workers";

export function findAccounts() {
  return exports.Accounts.getByName("accounts");
}
