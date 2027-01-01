import { CenteredPage } from "../components/centered-page";

export function NotFound() {
  return (
    <CenteredPage>
      <div className="flex flex-col items-center gap-6">
        <h1 className="page-title">Page not found</h1>
        <a href="/starling/admin" className="underline">
          Go to the dashboard
        </a>
      </div>
    </CenteredPage>
  );
}
