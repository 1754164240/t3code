import { describe, expect, it } from "vite-plus/test";

import {
  resolveSpaFrameHeaders,
  resolveWhitefieldFrameAncestors,
} from "./WhitefieldFrameHeaders.ts";

describe("WhitefieldFrameHeaders", () => {
  it("defaults to fail-closed frame-ancestors none and X-Frame-Options DENY", () => {
    expect(resolveWhitefieldFrameAncestors({})).toEqual([]);
    expect(resolveSpaFrameHeaders({})).toEqual({
      "Content-Security-Policy": "frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
    });
  });

  it("allows valid explicit http/https origins and drops X-Frame-Options when configured", () => {
    const env = {
      WF_FRAME_ANCESTORS: "https://pitp.example.internal, http://localhost:8080/",
    };
    expect(resolveWhitefieldFrameAncestors(env)).toEqual([
      "https://pitp.example.internal",
      "http://localhost:8080",
    ]);
    expect(resolveSpaFrameHeaders(env)).toEqual({
      "Content-Security-Policy":
        "frame-ancestors 'self' https://pitp.example.internal http://localhost:8080",
    });
  });

  it("rejects wildcards, non-http protocols, and URLs with paths or credentials", () => {
    const env = {
      WF_FRAME_ANCESTORS:
        "* https://*.example.com javascript:alert(1) https://user:pass@evil.com https://pitp.example.internal/subpath",
    };
    expect(resolveWhitefieldFrameAncestors(env)).toEqual([]);
    expect(resolveSpaFrameHeaders(env)).toEqual({
      "Content-Security-Policy": "frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
    });
  });
});
