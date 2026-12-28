import * as z from "zod/mini";
import type { StarlingServerOptions } from "@byearlybird/starling-server";

export type Settings = Pick<
  StarlingServerOptions,
  "adminPassword" | "trustProxy" | "allowedOrigins" | "dashboardName"
>;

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
  z.transform((value): Settings["trustProxy"] => {
    if (value === "false") return null;
    return value === "true" ? "x-forwarded-for" : value;
  }),
);

/** A comma-separated list. Refuses any entry that no browser would send as its `Origin`. */
const AllowedOriginsSchema = z.pipe(
  z.string(),
  z.transform((value, context): Settings["allowedOrigins"] => {
    if (value.trim() === "*") return "*";

    const origins = value.split(",").map((entry) => entry.trim());
    for (const origin of origins) {
      if (isOrigin(origin)) continue;
      context.issues.push({
        code: "custom",
        input: value,
        message: `ALLOWED_ORIGINS must be "*" or a comma-separated list of origins like "https://app.example.com", with no path or trailing slash. "${origin}" isn't one`,
      });
    }
    return origins;
  }),
);

function isOrigin(value: string): boolean {
  // A URL may contain a *, but origins are compared exactly, so it would never match.
  if (value.includes("*") || !URL.canParse(value)) return false;
  // Not `URL.origin`, which is "null" for schemes like Capacitor's capacitor://localhost.
  const { protocol, host } = new URL(value);
  return host !== "" && value === `${protocol}//${host}`;
}

const SettingsSchema = z.object({
  ADMIN_PASSWORD: z
    .string(INVALID_ADMIN_PASSWORD)
    .check(z.minLength(12, INVALID_ADMIN_PASSWORD)),
  TRUST_PROXY: z._default(TrustProxySchema, null),
  ALLOWED_ORIGINS: z._default(AllowedOriginsSchema, "*"),
  DASHBOARD_NAME: z._default(
    z
      .string()
      .check(z.trim(), z.minLength(1, "DASHBOARD_NAME must not be blank")),
    "Starling",
  ),
});

/**
 * Reads `ADMIN_PASSWORD`, `TRUST_PROXY`, `ALLOWED_ORIGINS` and `DASHBOARD_NAME`, as from
 * `process.env`. Throws an error that lists everything wrong, as Starling can't start without its
 * settings.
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
  const { ADMIN_PASSWORD, TRUST_PROXY, ALLOWED_ORIGINS, DASHBOARD_NAME } =
    result.data;
  return {
    adminPassword: ADMIN_PASSWORD,
    trustProxy: TRUST_PROXY,
    allowedOrigins: ALLOWED_ORIGINS,
    dashboardName: DASHBOARD_NAME,
  };
}
