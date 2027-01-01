import { oc } from "@orpc/contract";
import * as z from "zod/mini";
import { AccountKeysSchema, PasswordKeysSchema, UserSchema } from "./auth";

/** One of a user's StarlingDB databases, by the name their app syncs it under. */
const UserDatabaseSchema = z.object({
  name: z.string(),
  sizeBytes: z.number(),
  modifiedAtMs: z.number(),
});
export type UserDatabase = z.infer<typeof UserDatabaseSchema>;

/** One of a database's collections, with only its first records, in order of their IDs. */
const CollectionSchema = z.object({
  name: z.string(),
  recordCount: z.number(),
  records: z.array(
    z.object({ id: z.string(), values: z.record(z.string(), z.unknown()) }),
  ),
});
export type Collection = z.infer<typeof CollectionSchema>;

const UserDetailsSchema = z.object({
  user: UserSchema,
  databases: z.array(UserDatabaseSchema),
  /** `null` if the user has no databases. */
  openDatabase: z.nullable(
    z.object({ name: z.string(), collections: z.array(CollectionSchema) }),
  ),
});
export type UserDetails = z.infer<typeof UserDetailsSchema>;

/** Lets whoever holds it set the user's password, once. The dashboard makes it into a link. */
const ResetSchema = z.object({ secret: z.string(), expiresAtMs: z.number() });
export type Reset = z.infer<typeof ResetSchema>;

const ResetSecretSchema = z.string("Expected a secret");

/** The API behind the dashboard, under `/admin/api` to keep clear of its pages. Only `users` needs the admin signed in. */
export const adminContract = {
  /** What the dashboard calls itself, on its sign-in page and the page for reset links too. */
  dashboardName: {
    read: oc
      .route({ method: "GET", path: "/admin/api/dashboard-name" })
      .output(z.object({ name: z.string() })),
  },
  session: {
    read: oc
      .route({ method: "GET", path: "/admin/api/session" })
      .output(z.object({ signedIn: z.boolean() })),
    create: oc
      .route({ method: "POST", path: "/admin/api/session", successStatus: 204 })
      .input(
        z.object(
          { password: z.string("Expected a password") },
          "Expected a JSON body with a password",
        ),
      )
      .output(z.void()),
    delete: oc
      .route({
        method: "DELETE",
        path: "/admin/api/session",
        successStatus: 204,
      })
      .output(z.void()),
  },
  users: {
    list: oc
      .route({ method: "GET", path: "/admin/api/users" })
      .output(z.object({ users: z.array(UserSchema) })),
    /** Any reset the user already had stops working. */
    createReset: oc
      .route({
        method: "POST",
        path: "/admin/api/users/{id}/reset",
        successStatus: 201,
      })
      .input(z.object({ id: z.string() }))
      .output(z.object({ reset: ResetSchema })),
    delete: oc
      .route({
        method: "DELETE",
        path: "/admin/api/users/{id}",
        successStatus: 204,
      })
      .input(z.object({ id: z.string() }))
      .output(z.void()),
    /** Opens the user's first database unless given the name of another. */
    read: oc
      .route({ method: "GET", path: "/admin/api/users/{id}" })
      .input(z.object({ id: z.string(), database: z.optional(z.string()) }))
      .output(UserDetailsSchema),
  },
};

/** The API behind the page that a reset link opens, at `/auth/reset`. An invalid secret is `NOT_FOUND`. */
export const resetContract = {
  read: oc
    .route({ method: "POST", path: "/auth/reset/read" })
    .input(z.object({ secret: ResetSecretSchema }))
    .output(z.object({ email: z.string(), recoveryWrappedKey: z.string() })),
  /** Keeps the account key, and so the user's data. */
  recover: oc
    .route({ method: "POST", path: "/auth/reset/recover", successStatus: 204 })
    .input(z.object({ secret: ResetSecretSchema, keys: PasswordKeysSchema }))
    .output(z.void()),
  /** Replaces the user with a new one with the same email, and deletes their data. */
  startOver: oc
    .route({
      method: "POST",
      path: "/auth/reset/start-over",
      successStatus: 204,
    })
    .input(z.object({ secret: ResetSecretSchema, keys: AccountKeysSchema }))
    .output(z.void()),
};
