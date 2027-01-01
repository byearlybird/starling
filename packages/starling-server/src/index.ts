import { readBuiltDashboardFile } from "./build-dashboard";
import {
  createStarlingWith,
  type Starling,
  type StarlingOptions,
} from "./starling";

export type { AllowedOrigins } from "./api/cors";
export type {
  AddressSource,
  BasePath,
  HandleRequest,
} from "./api/handle-request";
export type { TrustProxy } from "./api/rate-limit";
export type { User } from "@starling/contract";
export type { Starling, StarlingOptions };

/** Runs from source. The published package has `prebuilt-index.ts` in place of this. */
export function createStarling(options: StarlingOptions): Starling {
  return createStarlingWith(readBuiltDashboardFile, options);
}
