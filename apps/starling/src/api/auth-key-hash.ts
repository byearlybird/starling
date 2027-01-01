// Another runtime has to read these hashes too, which are Argon2id in PHC format, or nobody who has
// an account could sign in.

export function hashAuthKey(authKey: string): Promise<string> {
  return Bun.password.hash(authKey);
}

export function isAuthKeyForHash(
  authKey: string,
  authKeyHash: string,
): Promise<boolean> {
  return Bun.password.verify(authKey, authKeyHash);
}
