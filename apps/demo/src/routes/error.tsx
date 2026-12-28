import { Button, Message } from "@byearlybird/ui";
import { useEffect } from "react";
import { CenteredPage } from "../components/centered-page";

export function ErrorPage({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => console.error(error), [error]);

  return (
    <CenteredPage>
      <div className="flex w-full max-w-xs flex-col gap-6">
        <Message tone="danger">Something went wrong.</Message>
        <Button onClick={retry}>Try again</Button>
      </div>
    </CenteredPage>
  );
}
