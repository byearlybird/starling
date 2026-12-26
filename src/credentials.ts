export type Credentials = { email: string; password: string };

export const MIN_USER_PASSWORD_LENGTH = 8;

/** Emails are lowercased, so one address can't hold two accounts. */
export function parseCredentials(body: unknown): Credentials | null {
  if (typeof body !== "object" || body === null) return null;
  if (!("email" in body) || typeof body.email !== "string") return null;
  if (!("password" in body) || typeof body.password !== "string") return null;

  const email = body.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return null;
  if (body.password.length < MIN_USER_PASSWORD_LENGTH) return null;
  return { email, password: body.password };
}

export const CREDENTIALS_ERROR = `Expected an email and a password of at least ${MIN_USER_PASSWORD_LENGTH} characters`;
