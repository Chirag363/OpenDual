import type { ErrorCode } from "@opendual/protocol";

/** A refusal the client sees, with its HTTP status. */
export class RequestError extends Error {
  readonly status: number;
  readonly code: ErrorCode | undefined;
  constructor(status: number, message: string, code?: ErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
