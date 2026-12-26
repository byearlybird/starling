import { Message } from "@byearlybird/ui";
import { useEffect, useState } from "react";
import { api, logAndDescribeError } from "./client";
import "./index.css";
import { SignIn } from "./SignIn";
import { Users } from "./Users";

type View =
  | { name: "loading" }
  | { name: "failed"; message: string }
  | { name: "signed-out" }
  | { name: "signed-in" };

export function App() {
  const [view, setView] = useState<View>({ name: "loading" });

  useEffect(() => {
    api.admin.session.read().then(
      ({ signedIn }) =>
        setView(signedIn ? { name: "signed-in" } : { name: "signed-out" }),
      (error: unknown) =>
        setView({ name: "failed", message: logAndDescribeError(error) }),
    );
  }, []);

  switch (view.name) {
    case "loading":
      return null;
    case "failed":
      return (
        <main className="grid h-full place-items-center p-6">
          <Message tone="danger">{view.message}</Message>
        </main>
      );
    case "signed-out":
      return <SignIn onSignedIn={() => setView({ name: "signed-in" })} />;
    case "signed-in":
      return <Users onSignedOut={() => setView({ name: "signed-out" })} />;
  }
}
