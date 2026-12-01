/** Cookie names set by the API (apps/api/src/config.ts). __Host- prefixed in production. */
const prod = process.env.NODE_ENV === 'production';
export const ACCESS_COOKIE = prod ? '__Host-krama_at' : 'krama_at';
export const REFRESH_COOKIE = prod ? '__Host-krama_rt' : 'krama_rt';

export const API_ORIGIN = process.env.API_URL ?? 'http://localhost:4000';
