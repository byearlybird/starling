/** The code of a `StarlingError` when no reply came back. */
export const UNREACHABLE = "UNREACHABLE";

/** Why an account's action failed, in words fit to show the user. */
export class StarlingError extends Error {
  constructor(
    /** Starling's own, such as `EMAIL_TAKEN`, or `UNREACHABLE` if no reply came back. */
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StarlingError";
  }
}
