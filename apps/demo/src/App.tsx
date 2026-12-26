import { Button, Message } from "@byearlybird/ui";
import type { User } from "@sync/contract";
import { useEffect, useState } from "react";
import { logAndDescribeError, readCurrentUser, signOut } from "./auth";
import { Login } from "./Login";

type View =
  | { name: "loading" }
  | { name: "failed"; message: string }
  | { name: "signed-out" }
  | { name: "signed-in"; user: User };

export function App() {
  const [view, setView] = useState<View>({ name: "loading" });

  useEffect(() => {
    readCurrentUser().then(
      (user) =>
        setView(user ? { name: "signed-in", user } : { name: "signed-out" }),
      (error: unknown) =>
        setView({ name: "failed", message: logAndDescribeError(error) }),
    );
  }, []);

  return (
    <main className="grid h-full place-items-center p-6">
      {view.name === "failed" && (
        <Message tone="danger">{view.message}</Message>
      )}
      {view.name === "signed-out" && (
        <Login onSignedIn={(user) => setView({ name: "signed-in", user })} />
      )}
      {view.name === "signed-in" && (
        <Account
          user={view.user}
          onSignedOut={() => setView({ name: "signed-out" })}
        />
      )}
    </main>
  );
}

function Account({
  user,
  onSignedOut,
}: {
  user: User;
  onSignedOut: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut() {
    try {
      await signOut();
      onSignedOut();
    } catch (error) {
      setError(logAndDescribeError(error));
    }
  }

  return (
    <div className="flex w-full max-w-xs flex-col gap-6">
      <h1 className="page-title">You’re signed in</h1>
      <p className="break-words">{user.email}</p>
      {error && <Message tone="danger">{error}</Message>}
      <Button onClick={handleSignOut}>Sign out</Button>
    </div>
  );
}
