export function readBearerToken(headers: Headers): string | null {
  return headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? null;
}
