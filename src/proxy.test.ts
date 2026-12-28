import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The proxy reads CSP_MODE once per process, so each case loads a fresh copy.
async function loadProxy(env: Record<string, string | undefined>): Promise<typeof import("@/proxy").proxy> {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return (await import("@/proxy")).proxy;
}

const ISSUER = "https://auth.example.org/auth/realms/test";

function page(path: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost${path}`, { headers: { "x-real-ip": "203.0.113.9", ...headers } });
}

/** The request headers NextResponse.next passes on to the render. */
function forwarded(res: Response, name: string): string | null {
  return res.headers.get(`x-middleware-request-${name}`);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("proxy CSP", () => {
  it("reports by default: Report-Only on the response, the same policy and the nonce for the render", async () => {
    const proxy = await loadProxy({ CSP_MODE: undefined, AUTH_KEYCLOAK_ISSUER: ISSUER });
    const res = await proxy(page("/wiki"));
    const policy = res.headers.get("content-security-policy-report-only");
    expect(policy).toBeTruthy();
    expect(res.headers.get("content-security-policy")).toBeNull();

    const nonce = forwarded(res, "x-nonce");
    expect(nonce).toBeTruthy();
    expect(policy).toContain(`'nonce-${nonce}'`);
    expect(forwarded(res, "content-security-policy-report-only")).toBe(policy);
    expect(policy).toContain("form-action 'self' https://auth.example.org");
  });

  it("makes a new nonce for every request", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    expect(forwarded(await proxy(page("/")), "x-nonce")).not.toBe(forwarded(await proxy(page("/")), "x-nonce"));
  });

  it("enforces with CSP_MODE=enforce", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    const res = await proxy(page("/login"));
    expect(res.headers.get("content-security-policy")).toContain("script-src 'self' 'nonce-");
    expect(res.headers.get("content-security-policy-report-only")).toBeNull();
  });

  it("sets no policy with CSP_MODE=off", async () => {
    const proxy = await loadProxy({ CSP_MODE: "off" });
    const res = await proxy(page("/wiki"));
    expect(res.headers.get("content-security-policy")).toBeNull();
    expect(res.headers.get("content-security-policy-report-only")).toBeNull();
    expect(forwarded(res, "x-nonce")).toBeNull();
  });

  it("never lets a client-sent nonce or policy reach the render", async () => {
    const proxy = await loadProxy({ CSP_MODE: "off" });
    const res = await proxy(page("/wiki", { "x-nonce": "attacker", "content-security-policy": "script-src *" }));
    expect(forwarded(res, "x-nonce")).toBeNull();
    expect(forwarded(res, "content-security-policy")).toBeNull();

    const reporting = await loadProxy({ CSP_MODE: "report" });
    const res2 = await reporting(page("/wiki", { "x-nonce": "attacker" }));
    expect(forwarded(res2, "x-nonce")).not.toBe("attacker");
  });

  it("treats an unknown mode as report and says so", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const proxy = await loadProxy({ CSP_MODE: "strict" });
    expect((await proxy(page("/"))).headers.get("content-security-policy-report-only")).toBeTruthy();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("unknown CSP_MODE"));
  });

  it("gives API responses no policy, and lets reports in without a session", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    const res = await proxy(new NextRequest("http://localhost/api/csp-report", { method: "POST", headers: { "x-real-ip": "203.0.113.10" } }));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get("content-security-policy")).toBeNull();
  });

  it("leaves CSP reports out of the shared API budget, which still limits other calls", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    const ip = { "x-real-ip": "203.0.113.11" };
    for (let i = 0; i < 400; i++) {
      const res = await proxy(new NextRequest("http://localhost/api/csp-report", { method: "POST", headers: ip }));
      expect(res.status).toBe(200);
    }
    // The 400 reports used none of the 300 a minute the IP's other calls share.
    for (let i = 0; i < 300; i++) expect((await proxy(page("/api/health", ip))).status).toBe(200);
    expect((await proxy(page("/api/health", ip))).status).toBe(429);
  });

  it("still sends a signed-out visitor of an app page to the login", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    const res = await proxy(page("/characters"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login?callbackUrl=%2Fcharacters");
  });

  it("lets a signed-out visitor read the privacy page, the book page, the deleted-account page, security.txt, robots.txt and the sitemap, and nothing beside them", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    for (const path of ["/privacy", "/book", "/account-deleted", "/account-deleted?kc_action_status=success", "/.well-known/security.txt", "/robots.txt", "/sitemap.xml"]) {
      expect((await proxy(page(path))).status).toBe(200);
    }
    for (const path of ["/.well-known/other.txt", "/privacy-admin", "/robots.txt.bak", "/bookshelf"]) {
      expect((await proxy(page(path))).status).toBe(307);
    }
  });
});

describe("the public pages' addresses", () => {
  const rewrite = (res: Response): string | null => {
    const to = res.headers.get("x-middleware-rewrite");
    return to && new URL(to).pathname + new URL(to).search;
  };
  const language = (res: Response): string | null => forwarded(res, "x-aedelore-address-locale");

  it("serves a Swedish address from the English one's page, in Swedish, signed in or not and whatever is chosen", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    for (const cookie of ["", "aedelore-locale=en", "aedelore-locale=sv"]) {
      const res = await proxy(page("/sv/wiki/search?q=elk", { cookie }));
      expect([res.status, rewrite(res), language(res)]).toEqual([200, "/wiki/search?q=elk", "sv"]);
      expect(res.headers.get("content-security-policy")).toContain("'nonce-");
    }
    expect(rewrite(await proxy(page("/sv")))).toBe("/");
  });

  it("serves an English address in English, and sends only a reader who chose Swedish to the Swedish one", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    for (const cookie of ["", "aedelore-locale=en", "aedelore-visit-locale=sv"]) {
      const res = await proxy(page("/wiki/bestiary", { cookie, "accept-language": "sv" }));
      expect([res.status, rewrite(res), language(res)]).toEqual([200, null, "en"]);
    }
    const sent = await proxy(page("/wiki/bestiary?lang=sv", { cookie: "aedelore-locale=sv" }));
    expect(sent.status).toBe(307);
    expect(new URL(sent.headers.get("location") ?? "", "http://localhost").href).toBe("http://localhost/sv/wiki/bestiary?lang=sv");
    expect(sent.headers.get("cache-control")).toContain("no-store");
  });

  it("opens nothing else under /sv, and never takes the language from the client's header", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    for (const path of ["/sv/characters", "/sv/system-admin", "/sv//evil.example"]) {
      const res = await proxy(page(path));
      expect([res.status, rewrite(res)]).toEqual([307, null]);
      expect(res.headers.get("location")).toContain("/login?callbackUrl=");
    }
    expect(language(await proxy(page("/login", { "x-aedelore-address-locale": "sv" })))).toBeNull();
  });

  it("remembers a Swedish visit without a choice for the sign-in, and forgets it on an English page", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    expect((await proxy(page("/sv"))).headers.get("set-cookie")).toContain("aedelore-visit-locale=sv");
    expect((await proxy(page("/sv", { cookie: "aedelore-visit-locale=sv" }))).headers.get("set-cookie")).toBeNull();
    expect((await proxy(page("/sv", { cookie: "aedelore-locale=en" }))).headers.get("set-cookie")).toBeNull();
    expect((await proxy(page("/"))).headers.get("set-cookie")).toBeNull();
    expect((await proxy(page("/", { cookie: "aedelore-visit-locale=sv" }))).headers.get("set-cookie")).toContain("aedelore-visit-locale=;");
  });
});

describe("the public pages' addresses in a further language", () => {
  const rewritten = (res: Response): string | null => {
    const to = res.headers.get("x-middleware-rewrite");
    return to && new URL(to).pathname + new URL(to).search;
  };
  const language = (res: Response): string | null => forwarded(res, "x-aedelore-address-locale");
  const location = (res: Response): string => new URL(res.headers.get("location") ?? "", "http://localhost").pathname;

  it("serves a Spanish address from the English one's page, in Spanish for everybody", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    for (const cookie of ["", "aedelore-locale=en", "aedelore-locale=sv", "aedelore-locale=es"]) {
      const res = await proxy(page("/es/wiki/search?q=elk", { cookie }));
      expect([res.status, rewritten(res), language(res)]).toEqual([200, "/wiki/search?q=elk", "es"]);
    }
    expect(rewritten(await proxy(page("/es")))).toBe("/");
    const book = await proxy(page("/es/book"));
    expect([book.status, rewritten(book), language(book)]).toEqual([200, "/book", "es"]);
  });

  it("sends a reader who chose Spanish from an English address to the Spanish one, and leaves a Swedish address alone", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    const cookie = "aedelore-locale=es";
    const sent = await proxy(page("/wiki/bestiary", { cookie }));
    expect([sent.status, location(sent)]).toEqual([307, "/es/wiki/bestiary"]);
    const swedish = await proxy(page("/sv/wiki/bestiary", { cookie }));
    expect([swedish.status, language(swedish)]).toEqual([200, "sv"]);
  });

  it("opens nothing else under /es", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    for (const path of ["/es/characters", "/es/sv/wiki", "/es//evil.example"]) {
      const res = await proxy(page(path));
      expect([res.status, location(res), rewritten(res)]).toEqual([307, "/login", null]);
    }
  });

  it("remembers the language of the visit without a choice, the one read last", async () => {
    const proxy = await loadProxy({ CSP_MODE: "enforce" });
    expect((await proxy(page("/es"))).headers.get("set-cookie")).toContain("aedelore-visit-locale=es");
    expect((await proxy(page("/es", { cookie: "aedelore-visit-locale=sv" }))).headers.get("set-cookie")).toContain("aedelore-visit-locale=es");
    expect((await proxy(page("/es", { cookie: "aedelore-visit-locale=es" }))).headers.get("set-cookie")).toBeNull();
    expect((await proxy(page("/", { cookie: "aedelore-visit-locale=es" }))).headers.get("set-cookie")).toContain("aedelore-visit-locale=;");
  });
});

describe("proxy and bearer tokens", () => {
  const bearer = { "x-real-ip": "203.0.113.20", authorization: "Bearer eyJhbGciOiJSUzI1NiJ9.e30.sig" };
  const cookie = { cookie: "__Secure-authjs.session-token=abc" };

  function api(path: string, method: string, headers: Record<string, string>): NextRequest {
    return new NextRequest(`http://localhost${path}`, { method, headers });
  }

  it("lets a token through to a call the MCP makes", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    const res = await proxy(api("/api/campaigns/7", "PUT", bearer));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("refuses a token on a route no MCP tool needs, with a code", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    for (const [path, method] of [["/api/account/login-history", "GET"], ["/api/trash/campaigns/7", "DELETE"], ["/api/campaigns/7", "DELETE"], ["/api/account/delete", "POST"]]) {
      const res = await proxy(api(path, method, bearer));
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "bearerRouteForbidden" });
    }
  });

  it("refuses a token on a public path that checks the user itself", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    expect((await proxy(api("/api/wiki/admin/pages", "POST", bearer))).status).toBe(403);
  });

  it("refuses a token that comes with a cookie, since the route would fall back to the token", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    expect((await proxy(api("/api/trash/campaigns/7", "DELETE", { ...bearer, ...cookie }))).status).toBe(403);
  });

  it("leaves the browser session alone", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    const res = await proxy(api("/api/trash/campaigns/7", "DELETE", { "x-real-ip": "203.0.113.21", ...cookie }));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy and writes from other sites", () => {
  const cookie = "__Secure-authjs.session-token=abc";

  function write(path: string, headers: Record<string, string>, method = "POST"): NextRequest {
    return new NextRequest(`http://localhost${path}`, { method, headers: { "x-real-ip": "203.0.113.30", ...headers } });
  }

  it("refuses a write with the session cookie from another origin, with a code", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const res = await proxy(write("/api/characters/7", { cookie, origin: "https://evil.example" }, method));
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "crossSiteRequest" });
    }
  });

  it("refuses a sibling subdomain, which SameSite=Lax lets through", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report", AUTH_URL: "https://play.example" });
    const headers = { cookie, origin: "https://staging.play.example", "sec-fetch-site": "same-site" };
    expect((await proxy(write("/api/account/delete", headers))).status).toBe(403);
    expect((await proxy(write("/api/account/delete", { cookie, "sec-fetch-site": "cross-site" }))).status).toBe(403);
  });

  it("refuses Origin null and a chunked session cookie from another origin", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    expect((await proxy(write("/api/campaigns", { cookie, origin: "null" }))).status).toBe(403);
    expect((await proxy(write("/api/campaigns", { cookie: "__Secure-authjs.session-token.0=a; __Secure-authjs.session-token.1=b", origin: "https://evil.example" }))).status).toBe(403);
  });

  it("also guards public paths that take the session, such as the wiki admin", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    expect((await proxy(write("/api/wiki/admin/pages", { cookie, origin: "https://evil.example" }))).status).toBe(403);
  });

  it("lets the app's own pages write, also behind the reverse proxy", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report", AUTH_URL: "https://play.example" });
    const own = await proxy(write("/api/characters/7", { cookie, origin: "http://localhost", "sec-fetch-site": "same-origin" }, "PUT"));
    expect(own.headers.get("x-middleware-next")).toBe("1");
    const behind = new NextRequest("http://127.0.0.1:3002/api/characters/7", {
      method: "PUT",
      headers: { cookie, origin: "https://play.example", host: "127.0.0.1:3002", "x-forwarded-host": "play.example", "x-real-ip": "203.0.113.31" },
    });
    expect((await proxy(behind)).headers.get("x-middleware-next")).toBe("1");
  });

  it("leaves reads, requests without the cookie, bearer requests and Auth.js's own routes alone", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report" });
    const evil = { origin: "https://evil.example" };
    expect((await proxy(write("/api/characters", { cookie, ...evil }, "GET"))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(write("/api/errors", evil))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(write("/api/characters/7", { ...evil, authorization: "Bearer t" }, "PUT"))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(write("/api/auth/signout", { cookie, ...evil }))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(write("/api/characters/7", { cookie }, "PUT"))).headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy rate limit per signed-in user", () => {
  const SECRET = "test-secret-for-the-session-cookie-0123456789";
  const NAME = "__Secure-authjs.session-token";

  async function sessionCookie(id: string): Promise<string> {
    const { encode } = await import("next-auth/jwt");
    return `${NAME}=${await encode({ token: { id, sub: `kc-${id}` }, secret: SECRET, salt: NAME })}`;
  }

  function call(ip: string, cookie?: string): NextRequest {
    return new NextRequest("http://localhost/api/health", { headers: { "x-real-ip": ip, ...(cookie ? { cookie } : {}) } });
  }

  async function statuses(proxy: Awaited<ReturnType<typeof loadProxy>>, count: number, req: () => Promise<NextRequest> | NextRequest): Promise<number[]> {
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push((await proxy(await req())).status);
    return out;
  }

  it("gives two players behind one router a bucket each", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report", AUTH_SECRET: SECRET });
    const ip = "198.51.100.40";
    const dm = await sessionCookie("dm");
    const player = await sessionCookie("player");
    expect(new Set(await statuses(proxy, 300, () => call(ip, dm)))).toEqual(new Set([200]));
    expect((await proxy(call(ip, dm))).status).toBe(429);
    expect((await proxy(call(ip, player))).status).toBe(200);
  });

  it("keys by the user, not the cookie string, which Auth.js encrypts anew on every read", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report", AUTH_SECRET: SECRET });
    // A fresh encryption of the same session on every request, from two addresses.
    const codes = await statuses(proxy, 301, async () => call(Math.random() < 0.5 ? "198.51.100.41" : "198.51.100.42", await sessionCookie("roamer")));
    expect(codes.slice(0, 300).every((c) => c === 200)).toBe(true);
    expect(codes[300]).toBe(429);
  });

  it("keeps the IP's bucket for visitors without a session, apart from the users behind it", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report", AUTH_SECRET: SECRET });
    const ip = "198.51.100.43";
    const user = await sessionCookie("user");
    await statuses(proxy, 300, () => call(ip, user));
    expect((await proxy(call(ip))).status).toBe(200);
    await statuses(proxy, 299, () => call(ip));
    expect((await proxy(call(ip))).status).toBe(429);
  });

  it("counts a cookie that does not decode against the IP", async () => {
    const proxy = await loadProxy({ CSP_MODE: "report", AUTH_SECRET: SECRET });
    const ip = "198.51.100.44";
    const garbled = `${NAME}=not-a-session`;
    const { encode } = await import("next-auth/jwt");
    const otherSecret = `${NAME}=${await encode({ token: { id: "someone" }, secret: "a-secret-this-app-does-not-have-0123456789", salt: NAME })}`;
    await statuses(proxy, 150, () => call(ip, garbled));
    await statuses(proxy, 150, () => call(ip, otherSecret));
    expect((await proxy(call(ip))).status).toBe(429);
  });
});
