import { describe, expect, it } from "vitest";
import {
  applySecurityHeaders,
  contentSecurityPolicy,
} from "../../src/middleware";

describe("security headers", () => {
  it("sends the content security policy and hardening headers in production", () => {
    const headers = new Headers();
    applySecurityHeaders(headers, true);

    expect(headers.get("Content-Security-Policy")).toBe(contentSecurityPolicy);
    expect(contentSecurityPolicy).toContain("frame-ancestors 'none'");
    expect(contentSecurityPolicy).toContain("script-src 'self'");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("leaves the policy out under astro dev, which injects inline code", () => {
    const headers = new Headers();
    applySecurityHeaders(headers, false);

    expect(headers.has("Content-Security-Policy")).toBe(false);
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});
