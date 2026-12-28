import { Button, Message } from "@byearlybird/ui";
import { useEffect } from "react";
import { describeError, logUnexpectedError } from "../client";
import { CenteredPage } from "../components/centered-page";
import { readSession } from "../session-actions";

export function ErrorPage({ error }: { error: unknown }) {
  useEffect(() => logUnexpectedError(error), [error]);

  return (
    <CenteredPage>
      <div className="flex w-full max-w-xs flex-col gap-6">
        <Message tone="danger">{describeError(error)}</Message>
        {/* Goes back to the session, as it may be what failed. */}
        <Button onClick={readSession}>Try again</Button>
      </div>
    </CenteredPage>
  );
}
