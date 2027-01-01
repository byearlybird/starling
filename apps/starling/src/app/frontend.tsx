import { LucideProvider } from "lucide-react";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { logUnexpectedError } from "./client";
import { DashboardNameContext, readDashboardName } from "./dashboard-name";
import "./index.css";
import { router } from "./router";
import { readSession } from "./session-actions";

void readSession();
// Before the first render, so the default name never flashes.
const dashboardName = await readDashboardName();
document.title = dashboardName;

const elem = document.getElementById("root")!;
const app = (
  <StrictMode>
    <DashboardNameContext value={dashboardName}>
      <LucideProvider strokeWidth={1.5}>
        <router.Routes />
      </LucideProvider>
    </DashboardNameContext>
  </StrictMode>
);

// Keeps one React root across hot reloads: https://bun.com/docs/bundler/hot-reloading#import-meta-hot-data
type HotData = { root?: Root };
((import.meta.hot.data as HotData).root ??= createRoot(elem, {
  onCaughtError: logUnexpectedError,
})).render(app);
