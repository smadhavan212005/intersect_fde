export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Not found') => new AppError(404, 'not_found', what);
export const forbidden = (msg = 'You do not have access to this') => new AppError(403, 'forbidden', msg);
export const badRequest = (msg: string, code = 'invalid') => new AppError(400, code, msg);
export const conflict = (msg: string, code = 'conflict') => new AppError(409, code, msg);
