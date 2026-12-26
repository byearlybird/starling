import { Button, Message } from "@byearlybird/ui";
import { useEffect } from "react";
import { describeError, logUnexpectedError } from "./auth";
import { CenteredPage } from "./CenteredPage";
import { readSession } from "./session";

export function ErrorPage({ error }: { error: unknown }) {
  useEffect(() => logUnexpectedError(error), [error]);

  return (
    <CenteredPage>
      <div className="flex w-full max-w-xs flex-col gap-6">
        <Message tone="danger">{describeError(error)}</Message>
        {/* Only reading the session can fail here. */}
        <Button onClick={readSession}>Try again</Button>
      </div>
    </CenteredPage>
  );
}
