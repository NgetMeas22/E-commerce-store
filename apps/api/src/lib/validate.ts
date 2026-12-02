import type { Request } from 'express';
import { z, type ZodType } from 'zod';
import { badRequest } from './http.js';

/** Field names people recognise, for the generic messages below. */
const LABELS: Record<string, string> = {
  name: 'Name', description: 'Description', priceCents: 'Price', compareAtCents: 'Compare-at price', categoryId: 'Category', slug: 'URL',
  art: 'Illustration', material: 'Material', details: 'Details', variants: 'Variants', color: 'Colour', colorHex: 'Colour', size: 'Size',
  stock: 'Stock', email: 'Email', password: 'Password', fullName: 'Full name', line1: 'Address', city: 'City', postalCode: 'Postal code',
  country: 'Country', phone: 'Phone', quantity: 'Quantity', assetIds: 'Photos', hint: 'Note', code: 'Code',
};

function labelFor(path: PropertyKey[]) {
  const key = [...path].reverse().find((p): p is string => typeof p === 'string');
  if (!key) return 'This field';
  return LABELS[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}

/**
 * Zod's built-in messages ("Too small: expected string to have >=10 characters") are for developers.
 * Schemas that set their own message keep it; the rest get a plain sentence naming the field (and the row, in lists).
 */
function friendly(issue: z.core.$ZodIssue): string {
  if (!/^(Too small|Too big|Invalid input|Invalid string|Invalid option|Invalid element|Invalid key)/.test(issue.message)) return issue.message;
  const field = labelFor(issue.path);
  const index = issue.path.find((p): p is number => typeof p === 'number');
  const row = index !== undefined ? ` (row ${index + 1})` : '';
  const i = issue as { minimum?: number | bigint; maximum?: number | bigint; origin?: string };
  switch (issue.code) {
    case 'too_small': {
      const min = Number(i.minimum);
      if (i.origin === 'string') return min <= 1 ? `${field} is required${row}` : `${field} needs at least ${min} characters${row}`;
      if (i.origin === 'array' || i.origin === 'set') return `Add at least ${min} to ${field.toLowerCase()}${row}`;
      return `${field} must be at least ${min}${row}`;
    }
    case 'too_big': {
      const max = Number(i.maximum);
      if (i.origin === 'string') return `${field} can be at most ${max} characters${row}`;
      if (i.origin === 'array' || i.origin === 'set') return `${field} can have at most ${max} items${row}`;
      return `${field} must be ${max} or less${row}`;
    }
    case 'invalid_type':
      return /received undefined|received null/.test(issue.message) ? `${field} is required${row}` : `${field} isn't valid${row}`;
    case 'invalid_format':
      return `${field} isn't in the right format${row}`;
    case 'invalid_value':
      return `Choose a valid ${field.toLowerCase()}${row}`;
    default:
      return `${field} isn't valid${row}`;
  }
}

function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = friendly(issue);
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
