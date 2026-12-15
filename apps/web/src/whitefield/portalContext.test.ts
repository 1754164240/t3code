import { describe, expect, it } from "vite-plus/test";

import { parseWhitefieldPortalParams, sanitizePortalReturnUrl } from "./portalContext";

describe("portalContext", () => {
  it("sanitizes returnUrl to only http and https protocols", () => {
    expect(sanitizePortalReturnUrl("https://portal.corp.example.com/qa?tab=1")).toBe(
      "https://portal.corp.example.com/qa?tab=1",
    );
    expect(sanitizePortalReturnUrl("http://10.0.0.12:8080/home")).toBe(
      "http://10.0.0.12:8080/home",
    );
    expect(sanitizePortalReturnUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizePortalReturnUrl("data:text/html,hi")).toBeNull();
    expect(sanitizePortalReturnUrl("")).toBeNull();
  });

  it("parses scene launch and portal metadata with alias fields", () => {
    const parsed = parseWhitefieldPortalParams(
      "?scene=unit-test&commit=5da0e766&docUrl=https%3A%2F%2Fdocs.corp.example.com%2Freq-1&portalName=%E6%B5%8B%E8%AF%95%E5%B9%B3%E5%8F%B0&returnUrl=https%3A%2F%2Fqa.corp.example.com",
    );
    expect(parsed.meta).toEqual({
      portalName: "测试平台",
      returnUrl: "https://qa.corp.example.com/",
    });
    expect(parsed.launch).toEqual({
      sceneId: "unit-test",
      values: {
        commit: "5da0e766",
        requirementDoc: "https://docs.corp.example.com/req-1",
        notes: "",
      },
    });
  });

  it("ignores unknown scenes while keeping valid portal metadata", () => {
    const parsed = parseWhitefieldPortalParams(
      "?scene=unknown&returnUrl=https%3A%2F%2Fportal.corp.example.com",
    );
    expect(parsed.launch).toBeNull();
    expect(parsed.meta?.returnUrl).toBe("https://portal.corp.example.com/");
  });
});
