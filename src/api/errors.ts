export type ApiErrorKind =
  | 'network' // could not reach the server
  | 'unauthorized' // 401: not signed in or session no longer valid
  | 'forbidden' // 403: signed in, but the role is not enough
  | 'not-found' // 404: missing, or no access (the API does not say which)
  | 'conflict' // 409
  | 'bad-request' // 400
  | 'rate-limited' // 429
  | 'unavailable' // 503
  | 'unexpected'; // anything else, including a response we could not understand

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  readonly retryAfterSeconds: number | undefined;

  constructor(kind: ApiErrorKind, status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function kindForStatus(status: number): ApiErrorKind {
  switch (status) {
    case 400:
      return 'bad-request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not-found';
    case 409:
      return 'conflict';
    case 429:
      return 'rate-limited';
    case 503:
      return 'unavailable';
    default:
      return 'unexpected';
  }
}

/** Parses the Retry-After header: seconds only, bounded so a bad value cannot stall the page. */
export function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(Math.ceil(n), 120);
}
