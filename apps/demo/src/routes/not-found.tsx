import { CenteredPage } from "../components/centered-page";

export function NotFound() {
  return (
    <CenteredPage>
      <div className="flex flex-col items-center gap-6">
        <h1 className="page-title">Page not found</h1>
        <a href="/" className="underline">
          Go to your account
        </a>
      </div>
    </CenteredPage>
  );
}
