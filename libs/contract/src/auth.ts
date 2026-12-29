import { oc } from "@orpc/contract";
import * as z from "zod/mini";

export const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  createdAtMs: z.number(),
});
export type User = z.infer<typeof UserSchema>;

const INVALID_EMAIL = "Expected an email address";
const INVALID_AUTH_KEY =
  "Expected an authKey from @byearlybird/starling-client, never the password itself";
const INVALID_WRAPPED_KEY =
  "Expected a wrappedKey and a recoveryWrappedKey from @byearlybird/starling-client";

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
export const PasswordKeysSchema = z.object({
  authKey: AuthKeySchema,
  wrappedKey: WrappedKeySchema,
});
export type PasswordKeys = z.infer<typeof PasswordKeysSchema>;

/** Everything `createAccountKey` makes for the server. */
export const AccountKeysSchema = z.extend(PasswordKeysSchema, {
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

const SessionSchema = z.object({
  user: UserSchema,
  wrappedKey: WrappedKeySchema,
  token: z.string(),
  /** If the token goes unused. Using it moves this later. */
  expiresAtMs: z.number(),
});
export type Session = z.infer<typeof SessionSchema>;

const EMAIL_TAKEN = { status: 409, message: "That email is already in use" };

/** The public API that apps call to sign their users up and in. The published client holds this one. */
export const authContract = {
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
  /** Deletes the user's synced data too. */
  deleteAccount: oc
    .route({
      method: "POST",
      path: "/auth/delete-account",
      successStatus: 204,
    })
    .input(CredentialsSchema)
    .output(z.void()),
};
