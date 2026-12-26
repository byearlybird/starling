import * as z from "zod/mini";
import { AllowedOriginsSchema } from "./allowed-origins";
import type { TrustProxy } from "./rate-limit";

const INVALID_ADMIN_PASSWORD =
  "Set ADMIN_PASSWORD to at least 12 characters (see .env.example)";

const TRUST_PROXY_VALUES = {
  false: "none",
  true: "x-forwarded-for",
  "x-real-ip": "x-real-ip",
} as const satisfies Record<string, TrustProxy>;

const TrustProxySchema = z.pipe(
  z.enum(
    ["false", "true", "x-real-ip"],
    'TRUST_PROXY must be "true", "false" or "x-real-ip"',
  ),
  z.transform((value): TrustProxy => TRUST_PROXY_VALUES[value]),
);

/** The environment variables that `.env.example` describes. */
const SettingsSchema = z.object({
  ADMIN_PASSWORD: z
    .string(INVALID_ADMIN_PASSWORD)
    .check(z.minLength(12, INVALID_ADMIN_PASSWORD)),
  TRUST_PROXY: z._default(TrustProxySchema, "none"),
  ALLOWED_ORIGINS: z._default(AllowedOriginsSchema, "*"),
});
export type Settings = z.infer<typeof SettingsSchema>;

/** Throws an error that lists everything wrong, as Sync can't start without its settings. */
export function parseSettings(env: Record<string, string | undefined>): Settings {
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
  return result.data;
}
