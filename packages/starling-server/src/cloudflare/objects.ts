import type { Collection, User } from "@starling/contract";
import { exports } from "cloudflare:workers";
import type { StarlingDatabase } from "./starling-database";

/** An object's methods, as another object calls them. */
type Remote<Methods> = {
  [Name in keyof Methods]: Methods[Name] extends (
    ...args: infer Args
  ) => infer Result
    ? (...args: Args) => Promise<Awaited<Result>>
    : never;
};

type Namespace<Methods> = { getByName: (name: string) => Remote<Methods> };

/** What the app's Worker exports, by the names it has to give them. */
const objects = exports as {
  StarlingAccounts: Namespace<{
    fetch: (req: Request) => Promise<Response>;
    authenticate: (authorization: string | null) => User | null;
    readDatabase: (
      userId: string,
      name: string,
    ) => Promise<Collection[] | null>;
  }>;
  StarlingDatabase: Namespace<StarlingDatabase>;
};

/** There's only one, so nothing else can change a user between a check and what follows it. */
export const findAccounts = () =>
  objects.StarlingAccounts.getByName("accounts");

export const findDatabase = (userId: string, name: string) =>
  objects.StarlingDatabase.getByName(`${userId}/${name}`);
