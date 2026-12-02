import { beforeEach, describe, expect, it, vi } from "vitest";

type Call = { path: string; method: string; headers: Headers };
const calls: Call[] = [];

vi.mock("@/lib/server/upstream", () => ({
  clientIpFromHeaders: (h: Headers) => h.get("x-real-ip"),
  forwardedHostFromHeaders: (h: Headers) => h.get("host"),
  fetchUpstream: async (
    path: string,
    init: { method: string; headers?: HeadersInit },
  ) => {
    calls.push({
      path,
      method: init.method,
      headers: new Headers(init.headers),
    });
    const body = JSON.stringify({
      success: true,
      data: { used: ["ABCD"], invalid: [], checked: 1 },
    });
    return {
      status: 429,
      headers: new Headers({
        "Content-Type": "application/json",
        "Retry-After": "12",
        "Set-Cookie": "leak=1",
      }),
      body: new TextEncoder().encode(body).buffer as ArrayBuffer,
    };
  },
}));

// The passthrough must never touch the session cookie helpers.
const sessionTouched = vi.fn();
vi.mock("@/lib/server/auth-tokens", () => ({
  getApiTokens: sessionTouched,
  persistApiTokens: sessionTouched,
  clearAuthSessionCookie: sessionTouched,
}));

import { proxyIntegrationsToUpstream } from "./integrations-proxy";

function req(
  path: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
) {
  return new Request(`https://olexfilms.app/api/v1/integrations/${path}`, init);
}

describe("integration X-Api-Key passthrough (TEC-1351)", () => {
  beforeEach(() => {
    calls.length = 0;
    sessionTouched.mockClear();
  });

  it("forwards X-Api-Key and drops cookies, Authorization and Origin", async () => {
    const res = await proxyIntegrationsToUpstream(
      ["service-numbers", "check"],
      req("service-numbers/check", {
        method: "POST",
        body: JSON.stringify({ codes: ["abcd"] }),
        headers: {
          "X-Api-Key": "olx_sn_test",
          "Content-Type": "application/json",
          Authorization: "Bearer someone-else",
          Cookie: "panel-session=abc",
          Origin: "https://evil.example",
          "X-Real-IP": "203.0.113.9",
        },
      }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("12");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.path).toBe("integrations/service-numbers/check");
    expect(call.method).toBe("POST");
    expect(call.headers.get("x-api-key")).toBe("olx_sn_test");
    expect(call.headers.get("authorization")).toBeNull();
    expect(call.headers.get("cookie")).toBeNull();
    expect(call.headers.get("origin")).toBeNull();
    expect(call.headers.get("x-forwarded-for")).toBe("203.0.113.9");
    expect(sessionTouched).not.toHaveBeenCalled();
  });

  it("rejects unsafe segments", async () => {
    for (const segs of [[], [".."], ["service-numbers", "%2e%2e"], ["a/b"]]) {
      const res = await proxyIntegrationsToUpstream(segs, req("x"));
      expect(res.status, segs.join("/")).toBe(404);
    }
    expect(calls).toHaveLength(0);
  });
});
