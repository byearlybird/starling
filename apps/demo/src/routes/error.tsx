import { Button, Message } from "@byearlybird/ui";
import { CenteredPage } from "../components/centered-page";

export function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <CenteredPage>
      <div className="flex w-full max-w-xs flex-col gap-6">
        <Message tone="danger">Something went wrong.</Message>
        <Button onClick={retry}>Try again</Button>
      </div>
    </CenteredPage>
  );
}
