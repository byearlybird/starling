import { oc } from "@orpc/contract";
import * as z from "zod/mini";

/** Every path below is under this one. */
export const API_PATH = "/api";

export const MIN_USER_PASSWORD_LENGTH = 8;

const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  createdAtMs: z.number(),
});
export type User = z.infer<typeof UserSchema>;

/** One of the files in a user's directory, each a StarlingDB database. */
const UserFileSchema = z.object({
  name: z.string(),
  sizeBytes: z.number(),
  modifiedAtMs: z.number(),
});
export type UserFile = z.infer<typeof UserFileSchema>;

/** One of a database's collections, with only its first records, in order of their IDs. */
const CollectionSchema = z.object({
  name: z.string(),
  recordCount: z.number(),
  records: z.array(
    z.object({ id: z.string(), values: z.record(z.string(), z.unknown()) }),
  ),
});
export type Collection = z.infer<typeof CollectionSchema>;

const INVALID_EMAIL = "Expected an email address";
const INVALID_USER_PASSWORD = `Expected a password of at least ${MIN_USER_PASSWORD_LENGTH} characters`;

// Lowercased, so one address can't hold two accounts.
const EmailSchema = z
  .string(INVALID_EMAIL)
  .check(
    z.trim(),
    z.toLowerCase(),
    z.regex(/^[^\s@]+@[^\s@]+$/, INVALID_EMAIL),
  );

const EXPECTED_CREDENTIALS =
  "Expected a JSON body with an email and a password";

/** Any password may be tried, so raising the minimum length can't lock out existing users. */
const CredentialsSchema = z.object(
  {
    email: EmailSchema,
    password: z
      .string("Expected a password")
      .check(z.minLength(1, "Expected a password")),
  },
  EXPECTED_CREDENTIALS,
);
export type Credentials = z.infer<typeof CredentialsSchema>;

const NewCredentialsSchema = z.object(
  {
    email: EmailSchema,
    password: z
      .string(INVALID_USER_PASSWORD)
      .check(z.minLength(MIN_USER_PASSWORD_LENGTH, INVALID_USER_PASSWORD)),
  },
  EXPECTED_CREDENTIALS,
);

const SessionSchema = z.object({
  user: UserSchema,
  token: z.string(),
  expiresAtMs: z.number(),
});
export type Session = z.infer<typeof SessionSchema>;

const EMAIL_TAKEN = {
  EMAIL_TAKEN: { status: 409, message: "That email is already in use" },
};

export const contract = {
  /** The public API that apps call to sign their users up and in. */
  auth: {
    signUp: oc
      .route({ method: "POST", path: "/auth/sign-up", successStatus: 201 })
      .errors(EMAIL_TAKEN)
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
      create: oc
        .route({ method: "POST", path: "/admin/users", successStatus: 201 })
        .errors(EMAIL_TAKEN)
        .input(NewCredentialsSchema)
        .output(z.object({ user: UserSchema })),
      delete: oc
        .route({
          method: "DELETE",
          path: "/admin/users/{id}",
          successStatus: 204,
        })
        .input(z.object({ id: z.string() }))
        .output(z.void()),
      files: oc
        .route({ method: "GET", path: "/admin/users/{id}/files" })
        .input(z.object({ id: z.string() }))
        .output(z.object({ user: UserSchema, files: z.array(UserFileSchema) })),
      file: oc
        .route({ method: "GET", path: "/admin/users/{id}/files/{name}" })
        .input(z.object({ id: z.string(), name: z.string() }))
        .output(
          z.object({
            user: UserSchema,
            name: z.string(),
            collections: z.array(CollectionSchema),
          }),
        ),
    },
  },
};
