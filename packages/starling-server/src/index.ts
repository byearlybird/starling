export type { AllowedOrigins } from "./api/cors";
export type { AddressSource, HandleRequest } from "./api/handle-request";
export type { TrustProxy } from "./api/rate-limit";
export type { Store } from "./api/store";
export type { Collection, User } from "@starling/contract";
export {
  createStarling,
  type Starling,
  type StarlingOptions,
} from "./starling";
