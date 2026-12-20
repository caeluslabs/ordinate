import type { ErrorCode } from '../api/ordinate-api.js';

export type { ErrorCode } from '../api/ordinate-api.js';

/** Every error Ordinate throws or reports. `code` is stable; the message is for humans. */
export class OrdinateError extends Error {
  readonly code: ErrorCode;
  /** Location in the options object, e.g. `series[1].encode.y`. */
  readonly path: string | undefined;

  constructor(code: ErrorCode, message: string, options: { path?: string; cause?: unknown } = {}) {
    super(options.path ? `${message} (at ${options.path})` : message, {
      cause: options.cause,
    });
    this.name = 'OrdinateError';
    this.code = code;
    this.path = options.path;
  }
}

export function fail(code: ErrorCode, message: string, path?: string, cause?: unknown): never {
  throw new OrdinateError(code, message, { ...(path && { path }), cause });
}

/** Report an invalid option at its original path, including any validation cause. */
export function invalidOption(message: string, path?: string, cause?: unknown): never {
  fail('invalid-option', message, path, cause);
}

export const disposedError = () => new OrdinateError('disposed', 'The chart has been disposed');
