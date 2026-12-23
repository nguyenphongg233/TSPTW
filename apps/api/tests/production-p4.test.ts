import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadApiConfig } from "../src/config.js";
import { AuthRepository } from "../src/db/auth-repository.js";
import { openSqliteDatabase } from "../src/db/client.js";
import { buildServer } from "../src/server.js";
import { AuthService } from "../src/services/auth-service.js";
import { GeoRoutingService } from "../src/services/geo-routing.js";
import { createMailer, type MailMessage } from "../src/services/mailer.js";

function extractCookieValue(
  setCookieHeaders: string | string[] | undefined,
  cookieName: string,
): string | null {
  if (!setCookieHeaders) return null;
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  for (const header of list) {
    if (header.startsWith(`${cookieName}=`)) {
      const firstPart = header.split(";")[0]?.trim() ?? "";
      const eq = firstPart.indexOf("=");
      if (eq > 0) return decodeURIComponent(firstPart.slice(eq + 1));
    }
  }
  return null;
}

describe("Production P4: Geo Search, Mailer, Billing & Per-Plan Rate Limiting", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("GeoRoutingService.searchPlaces & GET /api/v1/geo/search", () => {
    it("queries Nominatim, filters invalid coords, caches hits, and falls back on errors", async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              name: "Hanoi University of Science and Technology",
              display_name: "Hanoi University of Science and Technology, Hai Ba Trung, Hanoi, Vietnam",
              lon: "105.8431",
              lat: "21.0056",
              type: "university",
            },
            {
              display_name: "Bad Coords Place",
              lon: "not-a-number",
              lat: "21.0000",
            },
            {
              display_name: "Hoan Kiem Lake, Hanoi, Vietnam",
              lon: "105.8525",
              lat: "21.0287",
              type: "water",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      const service = new GeoRoutingService({
        osrmBaseUrl: "http://127.0.0.1:9",
        osrmTimeoutMs: 1000,
        nominatimBaseUrl: "https://nominatim.example.test",
        nominatimTimeoutMs: 2000,
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      const res1 = await service.searchPlaces("  Hanoi  ", 5);
      expect(res1.provider).toBe("nominatim");
      expect(res1.query).toBe("Hanoi");
      expect(res1.results).toHaveLength(2);
      expect(res1.results[0]).toEqual({
        displayName: "Hanoi University of Science and Technology, Hai Ba Trung, Hanoi, Vietnam",
        shortName: "Hanoi University of Science and Technology",
        lng: 105.8431,
        lat: 21.0056,
        type: "university",
      });
      expect(res1.results[1]?.shortName).toBe("Hoan Kiem Lake");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
      expect(calledUrl).toContain("https://nominatim.example.test/search?format=jsonv2&limit=5&q=Hanoi");

      const cached = await service.searchPlaces("hanoi", 5);
      expect(cached).toEqual(res1);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      fetchMock.mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }));
      const httpErrRes = await service.searchPlaces("Da Nang", 3);
      expect(httpErrRes).toEqual({ query: "Da Nang", provider: "fallback", results: [] });

      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      const netErrRes = await service.searchPlaces("Can Tho", 3);
      expect(netErrRes).toEqual({ query: "Can Tho", provider: "fallback", results: [] });
    });

    it("exposes GET /api/v1/geo/search and validates query length", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-p4-geo-"));
      const server = await buildServer({
        logger: false,
        config: {
          sqlitePath: path.join(tmpDir, "geo.sqlite"),
          tempDir: tmpDir,
          nominatimBaseUrl: "https://nominatim.example.test",
        },
      });
      try {
        const fetchMock = vi.fn().mockResolvedValueOnce(
          new Response(
            JSON.stringify([
              {
                name: "Ben Thanh Market",
                display_name: "Ben Thanh Market, District 1, Ho Chi Minh City, Vietnam",
                lon: "106.6980",
                lat: "10.7725",
                type: "marketplace",
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
        vi.stubGlobal("fetch", fetchMock);

        const badRes = await server.app.inject({
          method: "GET",
          url: "/api/v1/geo/search?q=a",
        });
        expect(badRes.statusCode).toBe(400);

        const okRes = await server.app.inject({
          method: "GET",
          url: "/api/v1/geo/search?q=Ben%20Thanh&limit=3",
        });
        expect(okRes.statusCode).toBe(200);
        const body = okRes.json();
        expect(body.provider).toBe("nominatim");
        expect(body.results).toHaveLength(1);
        expect(body.results[0].shortName).toBe("Ben Thanh Market");
      } finally {
        await server.app.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("Mailer & AuthService email dispatch", () => {
    it("uses console fallback when resendApiKey is absent and Resend API when configured", async () => {
      const infoLogs: unknown[] = [];
      const consoleMailer = createMailer(
        { resendApiKey: null, mailFrom: "TSPTW <no-reply@tsptw.studio>" },
        { info: (obj) => infoLogs.push(obj) },
      );
      const r1 = await consoleMailer.sendMail({
        to: "user@example.com",
        subject: "Test",
        text: "Hello",
      });
      expect(r1).toEqual({ delivered: false, provider: "console" });
      expect(infoLogs).toHaveLength(1);

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ id: "mail_1" }), { status: 200 }))
        .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
        .mockRejectedValueOnce(new Error("network down"));
      vi.stubGlobal("fetch", fetchMock);

      const warnLogs: unknown[] = [];
      const resendMailer = createMailer(
        { resendApiKey: "re_test_key", mailFrom: "TSPTW <no-reply@tsptw.studio>" },
        { info: () => {}, warn: (obj) => warnLogs.push(obj) },
      );

      expect(
        await resendMailer.sendMail({
          to: "alice@example.com",
          subject: "Welcome",
          text: "Hi",
          html: "<p>Hi</p>",
        }),
      ).toEqual({ delivered: true, provider: "resend" });
      expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.resend.com/emails");
      const reqInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
      expect((reqInit.headers as Record<string, string>).Authorization).toBe("Bearer re_test_key");

      expect(
        await resendMailer.sendMail({ to: "alice@example.com", subject: "Fail", text: "Hi" }),
      ).toEqual({ delivered: false, provider: "resend" });
      expect(
        await resendMailer.sendMail({ to: "alice@example.com", subject: "Error", text: "Hi" }),
      ).toEqual({ delivered: false, provider: "resend" });
      expect(warnLogs).toHaveLength(2);
    });

    it("dispatches password reset and email verification links through injected mailer", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-p4-mail-"));
      const db = openSqliteDatabase(path.join(tmpDir, "mail.sqlite"));
      try {
        const authRepo = new AuthRepository(db);
        authRepo.seedDefaultPlans();
        const sent: MailMessage[] = [];
        const config = loadApiConfig({
          sqlitePath: path.join(tmpDir, "mail.sqlite"),
          webBaseUrl: "https://app.tsptw.studio",
          devReturnAuthTokens: true,
        });
        const authService = new AuthService(authRepo, config, {
          mailer: {
            async sendMail(msg) {
              sent.push(msg);
              return { delivered: true, provider: "resend" };
            },
          },
        });

        const { user } = await authService.register(
          { email: "mailer@example.com", password: "Password123!", displayName: "Mailer User" },
          { ip: "127.0.0.1", userAgent: "vitest" },
        );

        const resetRes = authService.requestPasswordReset(user.email, "127.0.0.1");
        const verifyRes = authService.requestEmailVerification(user, "127.0.0.1");
        await Promise.resolve();

        expect(sent).toHaveLength(2);
        expect(sent[0]?.to).toBe("mailer@example.com");
        expect(sent[0]?.text).toContain(
          `https://app.tsptw.studio/reset-password?token=${resetRes.devToken}`,
        );
        expect(sent[1]?.to).toBe("mailer@example.com");
        expect(sent[1]?.text).toContain(
          `https://app.tsptw.studio/verify-email?token=${verifyRes.devToken}`,
        );
      } finally {
        db.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("Billing Checkout, Orders & Idempotent Webhook", () => {
    it("creates sandbox/VietQR orders, enforces webhook secret & self-serve switch flag, and activates idempotently", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-p4-billing-"));
      const server = await buildServer({
        logger: false,
        config: {
          sqlitePath: path.join(tmpDir, "billing.sqlite"),
          tempDir: tmpDir,
          cookieSecret: "billing-test-secret-32-bytes-min!",
          cookieSecure: false,
          billingWebhookSecret: "whsec_test_12345",
          vietqrBankId: "970436",
          vietqrAccountNo: "0123456789",
          vietqrAccountName: "TSPTW STUDIO",
          allowSelfServePlanSwitch: false,
          devReturnAuthTokens: false,
        },
      });

      try {
        const reg = await server.app.inject({
          method: "POST",
          url: "/api/v1/auth/register",
          payload: {
            email: "buyer@example.com",
            password: "Password123!",
            displayName: "Buyer User",
          },
        });
        expect(reg.statusCode).toBe(201);
        const sid = extractCookieValue(reg.headers["set-cookie"], "tsptw_sid")!;

        const blockedSwitch = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/change",
          headers: { cookie: `tsptw_sid=${encodeURIComponent(sid)}` },
          payload: { planId: "starter" },
        });
        expect(blockedSwitch.statusCode).toBe(403);
        expect(blockedSwitch.json().error.code).toBe("USE_CHECKOUT_FLOW");

        const checkoutRes = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/checkout",
          headers: { cookie: `tsptw_sid=${encodeURIComponent(sid)}` },
          payload: { planId: "starter" },
        });
        expect(checkoutRes.statusCode).toBe(201);
        const checkout = checkoutRes.json();
        expect(checkout.sandboxMode).toBe(false);
        expect(checkout.order.provider).toBe("vietqr");
        expect(checkout.order.status).toBe("pending");
        expect(checkout.order.paymentCode).toMatch(/^TSPTW[0-9A-F]{8}$/);
        expect(checkout.order.qrUrl).toContain("https://img.vietqr.io/image/970436-0123456789-compact2.png");
        expect(checkout.order.qrUrl).toContain(`addInfo=${checkout.order.paymentCode}`);
        expect(checkout.order.qrUrl).toContain("accountName=TSPTW%20STUDIO");

        const entCheckout = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/checkout",
          headers: { cookie: `tsptw_sid=${encodeURIComponent(sid)}` },
          payload: { planId: "enterprise" },
        });
        expect(entCheckout.statusCode).toBe(201);
        expect(entCheckout.json().sandboxMode).toBe(true);
        expect(entCheckout.json().order.provider).toBe("sandbox");
        expect(entCheckout.json().order.qrUrl).toBeNull();

        const ordersRes = await server.app.inject({
          method: "GET",
          url: "/api/v1/subscriptions/orders",
          headers: { cookie: `tsptw_sid=${encodeURIComponent(sid)}` },
        });
        expect(ordersRes.statusCode).toBe(200);
        expect(ordersRes.json().items).toHaveLength(2);

        const badSecretRes = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/webhook",
          headers: { "x-billing-webhook-secret": "wrong" },
          payload: { paymentCode: checkout.order.paymentCode },
        });
        expect(badSecretRes.statusCode).toBe(401);
        expect(badSecretRes.json().error.code).toBe("INVALID_WEBHOOK_SECRET");

        const missingOrderRes = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/webhook",
          headers: { "x-billing-webhook-secret": "whsec_test_12345" },
          payload: { paymentCode: "TSPTW00000000" },
        });
        expect(missingOrderRes.statusCode).toBe(404);
        expect(missingOrderRes.json().error.code).toBe("ORDER_NOT_FOUND");

        const confirm1 = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/webhook",
          headers: { "x-billing-webhook-secret": "whsec_test_12345" },
          payload: { paymentCode: checkout.order.paymentCode, providerRef: "FT20261222" },
        });
        expect(confirm1.statusCode).toBe(200);
        expect(confirm1.json().ok).toBe(true);
        expect(confirm1.json().alreadyPaid).toBe(false);
        expect(confirm1.json().order.status).toBe("paid");

        const confirm2 = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/webhook",
          headers: { "x-billing-webhook-secret": "whsec_test_12345" },
          payload: { paymentCode: checkout.order.paymentCode, providerRef: "FT20261222" },
        });
        expect(confirm2.statusCode).toBe(200);
        expect(confirm2.json().alreadyPaid).toBe(true);

        const meRes = await server.app.inject({
          method: "GET",
          url: "/api/v1/subscriptions/me",
          headers: { cookie: `tsptw_sid=${encodeURIComponent(sid)}` },
        });
        expect(meRes.statusCode).toBe(200);
        expect(meRes.json().plan.id).toBe("starter");

        const freeDowngrade = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/change",
          headers: { cookie: `tsptw_sid=${encodeURIComponent(sid)}` },
          payload: { planId: "free" },
        });
        expect(freeDowngrade.statusCode).toBe(200);
        expect(freeDowngrade.json().plan.id).toBe("free");

        const annualCheckoutRes = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/checkout",
          headers: { cookie: `tsptw_sid=${encodeURIComponent(sid)}` },
          payload: { planId: "pro", billingCycle: "annual" },
        });
        expect(annualCheckoutRes.statusCode).toBe(201);
        const annualOrder = annualCheckoutRes.json().order;
        expect(annualOrder.billingCycle).toBe("annual");
        expect(annualOrder.amountVnd).toBe(1_908_000);

        const confirmAnnual = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/webhook",
          headers: { "x-billing-webhook-secret": "whsec_test_12345" },
          payload: { paymentCode: annualOrder.paymentCode, providerRef: "FT2026ANNUAL" },
        });
        expect(confirmAnnual.statusCode).toBe(200);
        expect(confirmAnnual.json().order.status).toBe("paid");

        const annualMeRes = await server.app.inject({
          method: "GET",
          url: "/api/v1/subscriptions/me",
          headers: { cookie: `tsptw_sid=${encodeURIComponent(sid)}` },
        });
        expect(annualMeRes.statusCode).toBe(200);
        expect(annualMeRes.json().plan.id).toBe("pro");
        const expiresMs = new Date(annualMeRes.json().subscription.currentPeriodEnd).getTime();
        const daysRemaining = (expiresMs - Date.now()) / (24 * 60 * 60 * 1000);
        expect(daysRemaining).toBeGreaterThan(360);
        expect(daysRemaining).toBeLessThan(366);
      } finally {
        await server.app.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("rejects webhooks when secret is missing and devReturnAuthTokens is false", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-p4-wh-"));
      const server = await buildServer({
        logger: false,
        config: {
          sqlitePath: path.join(tmpDir, "wh.sqlite"),
          tempDir: tmpDir,
          billingWebhookSecret: null,
          devReturnAuthTokens: false,
        },
      });
      try {
        const res = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/webhook",
          payload: { paymentCode: "TSPTWDEADBEEF" },
        });
        expect(res.statusCode).toBe(403);
        expect(res.json().error.code).toBe("WEBHOOK_NOT_CONFIGURED");
      } finally {
        await server.app.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("Dynamic per-plan rate limiting on POST /api/v1/solve", () => {
    it("applies solveRateLimitMax to guests and plan.rateLimitPerMin to authenticated users", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-p4-rl-"));
      const server = await buildServer({
        logger: false,
        config: {
          sqlitePath: path.join(tmpDir, "rl.sqlite"),
          tempDir: tmpDir,
          trustProxy: true,
          maxConcurrentJobs: 2,
          maxQueueDepth: 20,
          rateLimitMax: 200,
          solveRateLimitMax: 2,
          solveRateLimitWindowMs: 60_000,
        },
      });

      const solvePayload = {
        input: { kind: "preset" as const, suite: "generated", name: "n50_01" },
        config: { solver: "heuristic" as const, timeLimitSec: 0.2 },
      };

      try {
        const guestHeaders = { "x-forwarded-for": "198.51.100.77" };
        for (let i = 0; i < 2; i++) {
          const r = await server.app.inject({
            method: "POST",
            url: "/api/v1/solve",
            headers: guestHeaders,
            payload: solvePayload,
          });
          expect(r.statusCode).toBe(202);
        }
        const guestBlocked = await server.app.inject({
          method: "POST",
          url: "/api/v1/solve",
          headers: guestHeaders,
          payload: solvePayload,
        });
        expect(guestBlocked.statusCode).toBe(429);
        expect(guestBlocked.json().error.code).toBe("RATE_LIMIT_EXCEEDED");

        const reg = await server.app.inject({
          method: "POST",
          url: "/api/v1/auth/register",
          payload: {
            email: "starter-rl@example.com",
            password: "Password123!",
            displayName: "Starter RL",
          },
        });
        expect(reg.statusCode).toBe(201);
        const sid = extractCookieValue(reg.headers["set-cookie"], "tsptw_sid")!;
        const authHeaders = {
          "x-forwarded-for": "198.51.100.77",
          cookie: `tsptw_sid=${encodeURIComponent(sid)}`,
        };

        const upgrade = await server.app.inject({
          method: "POST",
          url: "/api/v1/subscriptions/change",
          headers: authHeaders,
          payload: { planId: "starter" },
        });
        expect(upgrade.statusCode).toBe(200);

        for (let i = 0; i < 6; i++) {
          const r = await server.app.inject({
            method: "POST",
            url: "/api/v1/solve",
            headers: authHeaders,
            payload: solvePayload,
          });
          expect(r.statusCode).toBe(202);
        }
        const starterBlocked = await server.app.inject({
          method: "POST",
          url: "/api/v1/solve",
          headers: authHeaders,
          payload: solvePayload,
        });
        expect(starterBlocked.statusCode).toBe(429);
        expect(starterBlocked.json().error.code).toBe("RATE_LIMIT_EXCEEDED");
      } finally {
        await server.app.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
