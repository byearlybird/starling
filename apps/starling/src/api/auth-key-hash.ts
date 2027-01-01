// Argon2id in PHC format. Another implementation must read it too, or existing users can't sign in.

export function hashAuthKey(authKey: string): Promise<string> {
  return Bun.password.hash(authKey);
}

export function isAuthKeyForHash(
  authKey: string,
  authKeyHash: string,
): Promise<boolean> {
  return Bun.password.verify(authKey, authKeyHash);
}
