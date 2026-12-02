import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { HttpError } from '../lib/http.js';
import { Prisma } from '../lib/prisma.js';
import { config } from '../config.js';

/**
 * Column names behind a unique-constraint error. Prisma reports them as meta.target (classic engine),
 * or inside meta.driverAdapterError (driver adapters, which this app uses) as fields or an index name.
 */
function uniqueFields(err: Prisma.PrismaClientKnownRequestError): string[] {
  const meta = (err.meta ?? {}) as Record<string, unknown>;
  const target = meta.target;
  if (Array.isArray(target)) return target.map(String);
  if (typeof target === 'string') return [target];
  const cause = (meta.driverAdapterError as { cause?: { constraint?: { fields?: unknown; index?: unknown } } } | undefined)?.cause;
  const constraint = cause?.constraint;
  if (Array.isArray(constraint?.fields)) return constraint.fields.map((f) => String(f).replace(/"/g, ''));
  // Index names look like "Product_slug_key" or "ProductVariant_productId_color_size_key".
  if (typeof constraint?.index === 'string') return constraint.index.replace(/_key$/, '').split('_').slice(1);
  return [];
}

/** A plain-language message (and the form field to attach it to) for a duplicate value. Never echoes internals. */
function uniqueViolation(err: Prisma.PrismaClientKnownRequestError): { message: string; field?: string } {
  const fields = uniqueFields(err);
  const has = (f: string) => fields.includes(f);
  if (has('slug')) return { message: 'Another item already uses this URL', field: 'slug' };
  if (has('sku')) return { message: 'Two variants would get the same SKU. Rename a colour or size.', field: 'variants' };
  if (has('color') && has('size')) return { message: 'Each colour and size can only be listed once', field: 'variants' };
  if (has('email')) return { message: 'An account with this email already exists', field: 'email' };
  if (has('number')) return { message: 'That order number is already taken. Try again.' };
  return { message: 'This would create a duplicate. Something with the same details already exists.' };
}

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
    if (err.code === 'P2002') {
      const { message, field } = uniqueViolation(err);
      req.log.warn({ model: err.meta?.modelName, fields: uniqueFields(err) }, 'Unique constraint violation');
      return res.status(409).json({ error: { code: 'CONFLICT', message, details: field ? { fields: { [field]: message } } : undefined } });
    }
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
