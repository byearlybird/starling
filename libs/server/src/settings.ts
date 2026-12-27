import * as z from "zod/mini";
import { AllowedOriginsSchema, type AllowedOrigins } from "./allowed-origins";
import type { TrustProxy } from "./rate-limit";

const INVALID_ADMIN_PASSWORD =
  "Set the environment variable ADMIN_PASSWORD to at least 12 characters";

const TrustProxySchema = z.pipe(
  z.string().check(
    // Every such header has a hyphen, so a mistake such as "yes" isn't taken for one.
    z.regex(
      /^(true|false|[A-Za-z\d]+(-[A-Za-z\d]+)+)$/,
      'TRUST_PROXY must be "true", "false" or a header, such as "x-real-ip"',
    ),
  ),
  z.transform((value): TrustProxy => {
    if (value === "false") return null;
    return value === "true" ? "x-forwarded-for" : value;
  }),
);

const SettingsSchema = z.object({
  ADMIN_PASSWORD: z
    .string(INVALID_ADMIN_PASSWORD)
    .check(z.minLength(12, INVALID_ADMIN_PASSWORD)),
  TRUST_PROXY: z._default(TrustProxySchema, null),
  ALLOWED_ORIGINS: z._default(AllowedOriginsSchema, "*"),
});

export type Settings = {
  /** Signs in to the dashboard. */
  adminPassword: string;
  trustProxy: TrustProxy;
  allowedOrigins: AllowedOrigins;
};

/**
 * Reads `ADMIN_PASSWORD`, `TRUST_PROXY` and `ALLOWED_ORIGINS`, as from `process.env`. Throws an
 * error that lists everything wrong, as Sync can't start without its settings.
 */
export function readSettings(env: Record<string, string | undefined>): Settings {
  // A blank line in .env, such as `TRUST_PROXY=`, means the setting isn't set.
  const filledIn = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== ""),
  );
  const result = SettingsSchema.safeParse(filledIn);
  if (!result.success) {
    throw new Error(
      result.error.issues.map((issue) => issue.message).join("\n"),
    );
  }
  const { ADMIN_PASSWORD, TRUST_PROXY, ALLOWED_ORIGINS } = result.data;
  return {
    adminPassword: ADMIN_PASSWORD,
    trustProxy: TRUST_PROXY,
    allowedOrigins: ALLOWED_ORIGINS,
  };
}
