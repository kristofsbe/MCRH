import type { MiddlewareHandler } from "astro";

/**
 * The page loads only its own bundled script and stylesheet and posts only to
 * its own /api route, so everything is limited to 'self'. The policy is not
 * sent by `astro dev`, which injects inline scripts and styles.
 */
export const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

export function applySecurityHeaders(headers: Headers, production: boolean) {
  if (production) headers.set("Content-Security-Policy", contentSecurityPolicy);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
}

export const onRequest: MiddlewareHandler = async (_context, next) => {
  const response = await next();
  applySecurityHeaders(response.headers, import.meta.env.PROD);
  return response;
};
