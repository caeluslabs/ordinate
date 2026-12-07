export type ErrorCode =
  | 'invalid-option'
  | 'unknown-type'
  | 'unknown-field'
  | 'duplicate-id'
  | 'invalid-binding'
  | 'unsupported'
  | 'not-rendered'
  | 'disposed'
  | 'render-failed';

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
