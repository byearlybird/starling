import { createContext } from "react";
import { api, logUnexpectedError } from "./client";

const DEFAULT_NAME = "Starling";

export const DashboardNameContext = createContext(DEFAULT_NAME);

/** Falls back to the default, as the dashboard works without the server's name for it. */
export async function readDashboardName(): Promise<string> {
  try {
    const { name } = await api.admin.dashboardName.read();
    return name;
  } catch (error) {
    logUnexpectedError(error);
    return DEFAULT_NAME;
  }
}
