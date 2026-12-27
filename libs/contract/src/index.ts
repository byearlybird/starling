import { oc } from "@orpc/contract";
import * as z from "zod/mini";

/** Every path below is under this one. */
export const API_PATH = "/api";

export const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  createdAtMs: z.number(),
});
export type User = z.infer<typeof UserSchema>;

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

const INVALID_EMAIL = "Expected an email address";
const INVALID_AUTH_KEY =
  "Expected an authKey from @sync/account-key, never the password itself";
const INVALID_WRAPPED_KEY =
  "Expected a wrappedKey and a recoveryWrappedKey from @sync/account-key";

// Lowercased, so one address can't hold two accounts.
const EmailSchema = z
  .string(INVALID_EMAIL)
  .check(
    z.trim(),
    z.toLowerCase(),
    z.regex(/^[^\s@]+@[^\s@]+$/, INVALID_EMAIL),
  );

/** 32 bytes as base64url. Exact, so an app that sends the password itself is refused. */
const AuthKeySchema = z
  .string(INVALID_AUTH_KEY)
  .check(z.regex(/^[A-Za-z0-9_-]{43}$/, INVALID_AUTH_KEY));

/** 60 bytes as base64url: an IV, then the encrypted account key and its tag. */
const WrappedKeySchema = z
  .string(INVALID_WRAPPED_KEY)
  .check(z.regex(/^[A-Za-z0-9_-]{80}$/, INVALID_WRAPPED_KEY));

const CredentialsSchema = z.object(
  { email: EmailSchema, authKey: AuthKeySchema },
  "Expected a JSON body with an email and an authKey",
);
export type Credentials = z.infer<typeof CredentialsSchema>;

/** What a new password changes. */
const PasswordKeysSchema = z.object({
  authKey: AuthKeySchema,
  wrappedKey: WrappedKeySchema,
});
export type PasswordKeys = z.infer<typeof PasswordKeysSchema>;

/** Everything `createAccountKey` makes for the server. */
const AccountKeysSchema = z.extend(PasswordKeysSchema, {
  /** The same account key, wrapped by the user's recovery code instead. */
  recoveryWrappedKey: WrappedKeySchema,
});
export type AccountKeys = z.infer<typeof AccountKeysSchema>;

const NewCredentialsSchema = z.object(
  { email: EmailSchema, ...AccountKeysSchema.shape },
  "Expected a JSON body with an email, an authKey, a wrappedKey and a recoveryWrappedKey",
);
export type NewCredentials = z.infer<typeof NewCredentialsSchema>;

/** The email is part of how the keys are made, so changing either means sending all of these. */
const CredentialsChangeSchema = z.object(
  {
    current: CredentialsSchema,
    next: z.object(
      { email: EmailSchema, ...PasswordKeysSchema.shape },
      "Expected next to have an email, an authKey and a wrappedKey",
    ),
  },
  "Expected a JSON body with current and next credentials",
);
export type CredentialsChange = z.infer<typeof CredentialsChangeSchema>;

/** Lets whoever holds it set the user's password, once. The dashboard makes it into a link. */
const ResetSchema = z.object({ secret: z.string(), expiresAtMs: z.number() });
export type Reset = z.infer<typeof ResetSchema>;

const ResetSecretSchema = z.string("Expected a secret");

const SessionSchema = z.object({
  user: UserSchema,
  wrappedKey: WrappedKeySchema,
  token: z.string(),
  expiresAtMs: z.number(),
});
export type Session = z.infer<typeof SessionSchema>;

const EMAIL_TAKEN = { status: 409, message: "That email is already in use" };

export const contract = {
  /** The public API that apps call to sign their users up and in. */
  auth: {
    signUp: oc
      .route({ method: "POST", path: "/auth/sign-up", successStatus: 201 })
      .errors({ EMAIL_TAKEN })
      .input(NewCredentialsSchema)
      .output(SessionSchema),
    signIn: oc
      .route({ method: "POST", path: "/auth/sign-in" })
      .input(CredentialsSchema)
      .output(SessionSchema),
    signOut: oc
      .route({ method: "POST", path: "/auth/sign-out", successStatus: 204 })
      .output(z.void()),
    user: oc
      .route({ method: "GET", path: "/auth/user" })
      .output(z.object({ user: UserSchema })),
    /** Changes the email, password or both, and signs the user out everywhere else. */
    changeCredentials: oc
      .route({ method: "POST", path: "/auth/change-credentials" })
      .errors({ EMAIL_TAKEN })
      .input(CredentialsChangeSchema)
      .output(SessionSchema),
    /** Deletes the user's synced data too, in every app. */
    deleteAccount: oc
      .route({
        method: "POST",
        path: "/auth/delete-account",
        successStatus: 204,
      })
      .input(CredentialsSchema)
      .output(z.void()),
  },

  /** The API behind the page that a reset link opens. An invalid secret is `NOT_FOUND`. */
  reset: {
    read: oc
      .route({ method: "POST", path: "/reset/read" })
      .input(z.object({ secret: ResetSecretSchema }))
      .output(z.object({ email: z.string(), recoveryWrappedKey: z.string() })),
    /** Keeps the account key, and so the user's data. */
    recover: oc
      .route({ method: "POST", path: "/reset/recover", successStatus: 204 })
      .input(z.object({ secret: ResetSecretSchema, keys: PasswordKeysSchema }))
      .output(z.void()),
    /** Replaces the user with a new one with the same email, and deletes their data. */
    startOver: oc
      .route({ method: "POST", path: "/reset/start-over", successStatus: 204 })
      .input(z.object({ secret: ResetSecretSchema, keys: AccountKeysSchema }))
      .output(z.void()),
  },

  /** The API behind the dashboard. Everything but the session needs the admin signed in. */
  admin: {
    session: {
      read: oc
        .route({ method: "GET", path: "/admin/session" })
        .output(z.object({ signedIn: z.boolean() })),
      create: oc
        .route({ method: "POST", path: "/admin/session", successStatus: 204 })
        .input(
          z.object(
            { password: z.string("Expected a password") },
            "Expected a JSON body with a password",
          ),
        )
        .output(z.void()),
      delete: oc
        .route({ method: "DELETE", path: "/admin/session", successStatus: 204 })
        .output(z.void()),
    },
    users: {
      list: oc
        .route({ method: "GET", path: "/admin/users" })
        .output(z.object({ users: z.array(UserSchema) })),
      /** Any reset the user already had stops working. */
      createReset: oc
        .route({
          method: "POST",
          path: "/admin/users/{id}/reset",
          successStatus: 201,
        })
        .input(z.object({ id: z.string() }))
        .output(z.object({ reset: ResetSchema })),
      delete: oc
        .route({
          method: "DELETE",
          path: "/admin/users/{id}",
          successStatus: 204,
        })
        .input(z.object({ id: z.string() }))
        .output(z.void()),
      /** Opens the user's first database unless given the name of another. */
      read: oc
        .route({ method: "GET", path: "/admin/users/{id}" })
        .input(z.object({ id: z.string(), database: z.optional(z.string()) }))
        .output(UserDetailsSchema),
    },
  },
};
