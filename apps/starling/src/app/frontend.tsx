import { LucideProvider } from "lucide-react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { logUnexpectedError } from "./client";
import { DashboardNameContext, readDashboardName } from "./dashboard-name";
import "./index.css";
import { router } from "./router";
import { readSession } from "./session-actions";

void readSession();
// Before the first render, so the default name never flashes.
const dashboardName = await readDashboardName();
document.title = dashboardName;

createRoot(document.getElementById("root")!, {
  onCaughtError: logUnexpectedError,
}).render(
  <StrictMode>
    <DashboardNameContext value={dashboardName}>
      <LucideProvider strokeWidth={1.5}>
        <router.Routes />
      </LucideProvider>
    </DashboardNameContext>
  </StrictMode>,
);
