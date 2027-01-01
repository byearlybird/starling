import { exports } from "cloudflare:workers";
import type { Accounts } from "./accounts";

export function findAccounts(): DurableObjectStub<Accounts> {
  return exports.Accounts.getByName("accounts");
}
