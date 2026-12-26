import * as z from "zod/mini";

/** The websites whose pages may call the auth and sync APIs. */
export type AllowedOrigins = "*" | string[];

/** A comma-separated list. Refuses any entry that no browser would send as its `Origin`. */
export const AllowedOriginsSchema = z.pipe(
  z.string(),
  z.transform((value, context): AllowedOrigins => {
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
