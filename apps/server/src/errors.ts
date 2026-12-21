/** An error that maps directly onto an HTTP response. */
export class HttpError extends Error {
  override name = "HttpError";

  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 500,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
