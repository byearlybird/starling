import { Button, Message } from "@byearlybird/ui";
import { useStore } from "@nanostores/react";
import { useState } from "react";
import { logAndDescribeError } from "./auth";
import { $session, signOut } from "./session";

export function Account() {
  const session = useStore($session);
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut() {
    try {
      await signOut();
    } catch (error) {
      setError(logAndDescribeError(error));
    }
  }

  // The route's guard is about to replace this page.
  if (session.kind !== "signed-in") return null;

  return (
    <div className="flex w-full max-w-xs flex-col gap-6">
      <h1 className="page-title">You’re signed in</h1>
      <p className="break-words">{session.user.email}</p>
      {error && <Message tone="danger">{error}</Message>}
      <Button onClick={handleSignOut}>Sign out</Button>
    </div>
  );
}
