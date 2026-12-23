import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  AuthUserSchema,
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  ExportUserDataResponseSchema,
  ForgotPasswordRequestSchema,
  ListSecurityLogsResponseSchema,
  ListSessionsResponseSchema,
  LoginRequestSchema,
  MfaDisableRequestSchema,
  MfaEnableRequestSchema,
  MfaEnableResponseSchema,
  MfaSetupResponseSchema,
  MfaVerifyLoginRequestSchema,
  OkMessageResponseSchema,
  RegisterRequestSchema,
  ResetPasswordRequestSchema,
  RevokeOtherSessionsResponseSchema,
  UpdateProfileRequestSchema,
  UpdateUserPreferencesRequestSchema,
  UserPreferencesSchema,
  VerifyEmailConfirmRequestSchema,
} from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import { requireSession } from "../middleware/auth.js";
import {
  OAUTH_CALLBACK_PATH,
  OAUTH_STATE_COOKIE_NAME,
  parseCookies,
  sanitizeNextPath,
  serializeCookie,
  SESSION_COOKIE_NAME,
  type AuthService,
} from "../services/auth-service.js";
import { ValidationError } from "../services/inp-validator.js";

export interface AuthRouteDeps {
  config: ApiConfig;
  authService: AuthService;
}

const GoogleStartQuerySchema = z.object({
  next: z.string().max(512).optional(),
});

const GoogleCallbackQuerySchema = z.object({
  code: z.string().max(2048).optional(),
  state: z.string().max(256).optional(),
  error: z.string().max(128).optional(),
});

const SessionIdParamsSchema = z.object({
  id: z.string().min(12).max(64),
});

function buildRequestMeta(req: FastifyRequest) {
  const ua = req.headers["user-agent"];
  return {
    ip: req.ip || null,
    userAgent: typeof ua === "string" ? ua.slice(0, 256) : null,
  };
}

function setNoStoreHeaders(reply: FastifyReply): void {
  reply.header("Cache-Control", "no-store");
}

function sanitizeOAuthErrorParam(raw: string | undefined): string {
  if (!raw) return "oauth_failed";
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9_-]{1,64}$/.test(trimmed) ? trimmed : "oauth_failed";
}

export function registerAuthRoutes(app: FastifyInstance, deps: AuthRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const sessionMaxAgeSec = deps.config.sessionTtlDays * 24 * 60 * 60;

  typed.get("/api/v1/auth/me", async (req, reply) => {
    setNoStoreHeaders(reply);
    return deps.authService.buildMeResponse(req.auth, req.ip);
  });

  typed.post(
    "/api/v1/auth/register",
    {
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: RegisterRequestSchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const { user, sessionToken } = await deps.authService.register(
        req.body,
        buildRequestMeta(req),
      );
      reply.header(
        "Set-Cookie",
        serializeCookie(SESSION_COOKIE_NAME, sessionToken, {
          httpOnly: true,
          sameSite: "Lax",
          secure: deps.config.cookieSecure,
          maxAgeSec: sessionMaxAgeSec,
        }),
      );
      const sessionAuth = deps.authService.buildAuthContextForUser(
        user,
        sessionToken,
        req.auth.isLegacyAdminKey,
      );
      return reply.code(201).send(deps.authService.buildMeResponse(sessionAuth, req.ip));
    },
  );

  typed.post(
    "/api/v1/auth/login",
    {
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: LoginRequestSchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const result = await deps.authService.login(req.body, buildRequestMeta(req));
      if (result.mfaRequired) {
        return reply.code(200).send({
          mfaRequired: true,
          challengeToken: result.challengeToken,
          message: result.message,
        });
      }
      reply.header(
        "Set-Cookie",
        serializeCookie(SESSION_COOKIE_NAME, result.sessionToken, {
          httpOnly: true,
          sameSite: "Lax",
          secure: deps.config.cookieSecure,
          maxAgeSec: sessionMaxAgeSec,
        }),
      );
      const sessionAuth = deps.authService.buildAuthContextForUser(
        result.user,
        result.sessionToken,
        req.auth.isLegacyAdminKey,
      );
      return reply.code(200).send(deps.authService.buildMeResponse(sessionAuth, req.ip));
    },
  );

  typed.post("/api/v1/auth/logout", async (req, reply) => {
    setNoStoreHeaders(reply);
    const cookies = parseCookies(req.headers.cookie);
    const rawSid = cookies[SESSION_COOKIE_NAME] ?? null;
    deps.authService.logout(rawSid, req.auth.user?.id ?? null, buildRequestMeta(req));

    reply.header(
      "Set-Cookie",
      serializeCookie(SESSION_COOKIE_NAME, "", {
        httpOnly: true,
        sameSite: "Lax",
        secure: deps.config.cookieSecure,
        maxAgeSec: 0,
      }),
    );

    const guestCtx = deps.authService.buildGuestAuthContext(req.auth.isLegacyAdminKey);
    return reply.code(200).send(deps.authService.buildMeResponse(guestCtx, req.ip));
  });

  typed.patch(
    "/api/v1/auth/password",
    {
      preHandler: requireSession,
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.auth.user?.id ?? req.ip,
        },
      },
      schema: {
        body: ChangePasswordRequestSchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      if (req.auth.kind !== "session") {
        throw new ValidationError(
          403,
          "SESSION_REQUIRED",
          "Password changes require an active browser session",
        );
      }
      await deps.authService.changePassword(
        req.auth.user!.id,
        req.body,
        req.auth.sessionTokenHash,
        buildRequestMeta(req),
      );
      return { ok: true };
    },
  );

  typed.get(
    "/api/v1/auth/google/start",
    {
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        querystring: GoogleStartQuerySchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const { authorizeUrl, stateCookieValue } = deps.authService.buildGoogleAuthorizeUrl(
        req,
        req.query.next,
      );
      reply.header(
        "Set-Cookie",
        serializeCookie(OAUTH_STATE_COOKIE_NAME, stateCookieValue, {
          httpOnly: true,
          sameSite: "Lax",
          secure: deps.config.cookieSecure,
          path: OAUTH_CALLBACK_PATH,
          maxAgeSec: 600,
        }),
      );
      return reply.redirect(authorizeUrl);
    },
  );

  typed.get(
    "/api/v1/auth/google/callback",
    {
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax * 2,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        querystring: GoogleCallbackQuerySchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const cookies = parseCookies(req.headers.cookie);
      const stateCookieValue = cookies[OAUTH_STATE_COOKIE_NAME];

      const clearStateCookie = serializeCookie(OAUTH_STATE_COOKIE_NAME, "", {
        httpOnly: true,
        sameSite: "Lax",
        secure: deps.config.cookieSecure,
        path: OAUTH_CALLBACK_PATH,
        maxAgeSec: 0,
      });

      if (req.query.error) {
        reply.header("Set-Cookie", clearStateCookie);
        const safeErr = sanitizeOAuthErrorParam(req.query.error);
        const loginErrUrl = deps.authService.resolveWebRedirectUrl(
          req,
          `/login?error=${encodeURIComponent(safeErr)}`,
        );
        return reply.redirect(loginErrUrl);
      }

      try {
        const { sessionToken, nextPath } = await deps.authService.completeGoogleCallback(
          req,
          {
            code: req.query.code,
            state: req.query.state,
            stateCookieValue,
          },
          buildRequestMeta(req),
        );

        const sessionCookie = serializeCookie(SESSION_COOKIE_NAME, sessionToken, {
          httpOnly: true,
          sameSite: "Lax",
          secure: deps.config.cookieSecure,
          maxAgeSec: sessionMaxAgeSec,
        });
        reply.header("Set-Cookie", [clearStateCookie, sessionCookie]);
        return reply.redirect(deps.authService.resolveWebRedirectUrl(req, sanitizeNextPath(nextPath)));
      } catch (err) {
        reply.header("Set-Cookie", clearStateCookie);
        if (!(err instanceof ValidationError)) {
          req.log.error({ err }, "Google OAuth callback failed unexpectedly");
        }
        const safeCode =
          err instanceof ValidationError ? sanitizeOAuthErrorParam(err.code) : "oauth_failed";
        const loginErrUrl = deps.authService.resolveWebRedirectUrl(
          req,
          `/login?error=${encodeURIComponent(safeCode)}`,
        );
        return reply.redirect(loginErrUrl);
      }
    },
  );

  typed.get(
    "/api/v1/auth/sessions",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: ListSessionsResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const items = deps.authService.listSessions(req.auth.user!.id, req.auth.sessionTokenHash);
      return { items };
    },
  );

  typed.delete(
    "/api/v1/auth/sessions/:id",
    {
      preHandler: requireSession,
      schema: {
        params: SessionIdParamsSchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      deps.authService.revokeSession(req.auth.user!.id, req.params.id, req.ip || null);
      return { ok: true };
    },
  );

  typed.patch(
    "/api/v1/auth/profile",
    {
      preHandler: requireSession,
      schema: {
        body: UpdateProfileRequestSchema,
        response: {
          200: AuthUserSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.updateProfile(req.auth.user!, req.body, req.ip || null);
    },
  );

  typed.post(
    "/api/v1/auth/sessions/revoke-others",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: RevokeOtherSessionsResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.revokeOtherSessions(
        req.auth.user!.id,
        req.auth.sessionTokenHash,
        req.ip || null,
      );
    },
  );

  typed.get(
    "/api/v1/auth/preferences",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: UserPreferencesSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.getUserPreferences(req.auth.user!.id);
    },
  );

  typed.patch(
    "/api/v1/auth/preferences",
    {
      preHandler: requireSession,
      schema: {
        body: UpdateUserPreferencesRequestSchema,
        response: {
          200: UserPreferencesSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.updateUserPreferences(req.auth.user!.id, req.body);
    },
  );

  typed.get(
    "/api/v1/auth/export-data",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: ExportUserDataResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.exportUserData(req.auth.user!, req.ip || null);
    },
  );

  typed.delete(
    "/api/v1/auth/account",
    {
      preHandler: requireSession,
      schema: {
        body: DeleteAccountRequestSchema,
        response: {
          200: z.object({ ok: z.boolean() }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const result = await deps.authService.deleteAccount(
        req.auth.user!,
        req.body,
        req.ip || null,
      );
      reply.header(
        "Set-Cookie",
        serializeCookie(SESSION_COOKIE_NAME, "", {
          httpOnly: true,
          sameSite: "Lax",
          secure: deps.config.cookieSecure,
          maxAgeSec: 0,
        }),
      );
      return result;
    },
  );

  typed.post(
    "/api/v1/auth/forgot-password",
    {
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: ForgotPasswordRequestSchema,
        response: {
          200: OkMessageResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.requestPasswordReset(req.body.email, req.ip || null);
    },
  );

  typed.post(
    "/api/v1/auth/reset-password",
    {
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: ResetPasswordRequestSchema,
        response: {
          200: OkMessageResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.resetPassword(req.body.token, req.body.newPassword, req.ip || null);
    },
  );

  typed.post(
    "/api/v1/auth/verify-email/request",
    {
      preHandler: requireSession,
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.auth.user?.id ?? req.ip,
        },
      },
      schema: {
        response: {
          200: OkMessageResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.requestEmailVerification(req.auth.user!, req.ip || null);
    },
  );

  typed.post(
    "/api/v1/auth/verify-email/confirm",
    {
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: VerifyEmailConfirmRequestSchema,
        response: {
          200: OkMessageResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.confirmEmailVerification(req.body.token, req.ip || null);
    },
  );

  typed.get(
    "/api/v1/auth/security-log",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: ListSecurityLogsResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listSecurityLogs(req.auth.user!.id);
    },
  );

  typed.post(
    "/api/v1/auth/mfa/setup",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: MfaSetupResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.setupMfa(req.auth.user!);
    },
  );

  typed.post(
    "/api/v1/auth/mfa/enable",
    {
      preHandler: requireSession,
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: MfaEnableRequestSchema,
        response: {
          200: MfaEnableResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.enableMfa(req.auth.user!, req.body.code, req.ip || null);
    },
  );

  typed.post(
    "/api/v1/auth/mfa/disable",
    {
      preHandler: requireSession,
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: MfaDisableRequestSchema,
        response: {
          200: z.object({ ok: z.boolean() }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.disableMfa(req.auth.user!, req.body, req.ip || null);
    },
  );

  typed.post(
    "/api/v1/auth/mfa/verify-login",
    {
      config: {
        rateLimit: {
          max: deps.config.authRateLimitMax,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: MfaVerifyLoginRequestSchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const meta = buildRequestMeta(req);
      const { sessionToken, me } = deps.authService.verifyMfaLogin(
        req.body.challengeToken,
        req.body.code,
        meta.ip,
        meta.userAgent,
        req.auth.isLegacyAdminKey,
      );
      reply.header(
        "Set-Cookie",
        serializeCookie(SESSION_COOKIE_NAME, sessionToken, {
          httpOnly: true,
          sameSite: "Lax",
          secure: deps.config.cookieSecure,
          maxAgeSec: sessionMaxAgeSec,
        }),
      );
      return reply.code(200).send(me);
    },
  );
}
