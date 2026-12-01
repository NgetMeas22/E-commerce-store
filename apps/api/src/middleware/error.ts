import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { HttpError } from '../lib/http.js';
import { Prisma } from '../lib/prisma.js';
import { config } from '../config.js';

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.path} not found` } });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err instanceof multer.MulterError) {
    const messages: Partial<Record<multer.ErrorCode, [number, string]>> = {
      LIMIT_FILE_SIZE: [413, `Each photo must be under ${Math.round(config.uploads.maxFileBytes / 1024 / 1024)} MB`],
      LIMIT_FILE_COUNT: [400, `Upload up to ${config.uploads.maxFiles} photos at a time`],
      LIMIT_UNEXPECTED_FILE: [400, 'Send photos in the "files" field'],
    };
    const [status, message] = messages[err.code] ?? [400, 'That upload could not be processed'];
    return res.status(status).json({ error: { code: 'UPLOAD_INVALID', message } });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return res.status(409).json({ error: { code: 'CONFLICT', message: 'That record already exists' } });
    if (err.code === 'P2025') return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found' } });
    if (err.code === 'P2003') return res.status(409).json({ error: { code: 'CONFLICT', message: 'Record is still referenced elsewhere' } });
    // P2034: a serializable transaction lost a race. Safe to retry.
    if (err.code === 'P2034') return res.status(409).json({ error: { code: 'CONFLICT', message: 'Someone else changed this at the same time. Try again.' } });
  }
  const type = err && typeof err === 'object' && 'type' in err ? (err as { type: string }).type : null;
  if (type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Malformed JSON body' } });
  if (type === 'entity.too.large') return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } });

  // Unexpected: log the details (with the request id), tell the client nothing about internals.
  req.log.error({ err }, 'Unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side', requestId: String(req.id) } });
}
