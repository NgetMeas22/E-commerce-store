import type { Request } from 'express';
import { z, type ZodType } from 'zod';
import { badRequest } from './http.js';

function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    const first = Object.values(fields)[0] ?? 'Invalid request';
    throw badRequest(first, { fields });
  }
  return result.data;
}

export const body = <T>(req: Request, schema: ZodType<T>) => parse(schema, req.body);
export const query = <T>(req: Request, schema: ZodType<T>) => parse(schema, req.query);

/** Comma-separated query param -> string[] */
export const csv = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) => (v === undefined ? [] : (Array.isArray(v) ? v.join(',') : v).split(',').map((s) => s.trim()).filter(Boolean)));

export const id = z.string().min(1).max(64);

/** Validate a route param id (400 on anything malformed, never a 500). */
export const idParam = (value: unknown) => parse(id, value);
