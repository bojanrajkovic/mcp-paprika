/**
 * Error class hierarchy for Paprika API operations.
 *
 * - PaprikaError: base class for Paprika-specific errors
 * - PaprikaAuthError: authentication failures (extends PaprikaError)
 * - PaprikaAPIError: HTTP errors with status and endpoint (extends PaprikaError)
 *
 * The circuit-open surface lives in `src/utils/errors.ts` as the shared
 * `CircuitOpenError` (also used by `EmbeddingClient`); import it from there.
 *
 * All classes support ES2024 ErrorOptions for cause chaining.
 */

import type { CircuitOpenError } from "../utils/errors.js";

/**
 * The client's public error union: every public `PaprikaClient`
 * method errs with one of these. `PaprikaAPIError` / `PaprikaAuthError` pass
 * through from the wire classification (callers key on `PaprikaAPIError.status`
 * — e.g. purge_recipe's 404 idempotency branch); `CircuitOpenError` surfaces a
 * tripped breaker; a foreign escape (an undici `TypeError`, a `ZodError` on a
 * malformed body) is wrapped as a base `PaprikaError` at the edge with its
 * message preserved.
 */
export type PaprikaClientError = PaprikaError | CircuitOpenError;

/**
 * Base error class for all Paprika-related operations.
 * Extends the built-in Error class with proper name assignment.
 */
export class PaprikaError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PaprikaError";
  }
}

/**
 * Error thrown when authentication fails, for any reason. The subclasses name the two
 * reasons callers act on: {@link PaprikaCredentialsRejectedError} and
 * {@link PaprikaLoginThrottledError}.
 */
export class PaprikaAuthError extends PaprikaError {
  constructor(message = "Authentication failed", options?: ErrorOptions) {
    super(message, options);
    this.name = "PaprikaAuthError";
  }
}

/**
 * Paprika refused the email or password: HTTP 401/403 from the login endpoint, or an error
 * body that says so. Only this error means the credentials are wrong. Every other login
 * failure (timeout, network, 5xx, throttling, an answer we don't recognize) can clear up by
 * itself, so only this one may end the process.
 */
export class PaprikaCredentialsRejectedError extends PaprikaAuthError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PaprikaCredentialsRejectedError";
  }
}

/**
 * Login refused because of too many recent attempts, not because of the credentials.
 * Paprika reports this as HTTP 429, or as HTTP 200 with an `{ error }` body. Waiting fixes
 * it, and trying again right away makes it worse.
 */
export class PaprikaLoginThrottledError extends PaprikaAuthError {
  constructor(message: string, options?: ErrorOptions) {
    super(`Paprika is rate-limiting logins: ${message}`, options);
    this.name = "PaprikaLoginThrottledError";
  }
}

/**
 * Error thrown when an HTTP request to the Paprika API fails.
 * Captures the HTTP status code and endpoint for debugging.
 *
 * The error message is formatted as: "message (HTTP status from endpoint)"
 * Example: "Not found (HTTP 404 from /api/v2/sync/recipe/abc/)"
 */
export class PaprikaAPIError extends PaprikaError {
  readonly status: number;
  readonly endpoint: string;

  constructor(message: string, status: number, endpoint: string, options?: ErrorOptions) {
    super(`${message} (HTTP ${status} from ${endpoint})`, options);
    this.name = "PaprikaAPIError";
    this.status = status;
    this.endpoint = endpoint;
  }
}
