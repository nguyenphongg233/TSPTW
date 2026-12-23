import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hasRolePermission, type AdminPermission } from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import type { AuthContext, AuthService } from "../services/auth-service.js";
import { ValidationError } from "../services/inp-validator.js";

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext;
  }
}

export function resolveAllowedOrigins(raw: string): true | Array<string | RegExp> {
  const trimmed = raw.trim();
  if (trimmed === "*" || trimmed.length === 0) return true;
  return trimmed
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      if (entry.includes("*")) {
        const escaped = entry
          .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, "[^/]+");
        return new RegExp(`^${escaped}$`);
      }
      return entry;
    });
}

function isOriginAllowedForCsrf(originHeader: string, req: FastifyRequest, config: ApiConfig): boolean {
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") {
    return false;
  }

  const rawProtoHeader = config.trustProxy ? req.headers["x-forwarded-proto"] : undefined;
  const protoCandidate =
    typeof rawProtoHeader === "string"
      ? rawProtoHeader.split(",")[0]!.trim().toLowerCase()
      : Array.isArray(rawProtoHeader)
        ? rawProtoHeader[0]?.split(",")[0]?.trim().toLowerCase()
        : undefined;
  const reqProto =
    protoCandidate === "http" || protoCandidate === "https"
      ? protoCandidate
      : req.protocol === "https"
        ? "https"
        : "http";

  const hostHeader = (config.trustProxy ? req.headers["x-forwarded-host"] : undefined) ?? req.headers.host;
  const reqHost =
    typeof hostHeader === "string"
      ? hostHeader.split(",")[0]!.trim().toLowerCase()
      : Array.isArray(hostHeader)
        ? hostHeader[0]?.split(",")[0]?.trim().toLowerCase()
        : undefined;

  if (
    reqHost &&
    parsedOrigin.protocol === `${reqProto}:` &&
    parsedOrigin.host.toLowerCase() === reqHost
  ) {
    return true;
  }

  if (config.webBaseUrl && originHeader.toLowerCase() === config.webBaseUrl.toLowerCase()) {
    return true;
  }

  const allowed = resolveAllowedOrigins(config.corsOrigin);
  if (allowed === true) {
    return false;
  }
  return allowed.some((rule) =>
    typeof rule === "string" ? rule.toLowerCase() === originHeader.toLowerCase() : rule.test(originHeader),
  );
}

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

function extractRequestOriginOrReferer(req: FastifyRequest): string | null | "invalid" {
  const originHeader = req.headers.origin;
  if (typeof originHeader === "string" && originHeader.length > 0) {
    return originHeader;
  }
  const refererHeader = req.headers.referer;
  if (typeof refererHeader === "string" && refererHeader.length > 0) {
    try {
      return new URL(refererHeader).origin;
    } catch {
      return "invalid";
    }
  }
  return null;
}

export function registerAuthMiddleware(
  app: FastifyInstance,
  authService: AuthService,
  config: ApiConfig,
): void {
  app.addHook("onRequest", async (req) => {
    req.auth = authService.getAuthContextFromRequest(req);

    if (req.auth.kind === "session" && MUTATING_METHODS.has(req.method)) {
      const origin = extractRequestOriginOrReferer(req);
      if (origin === "invalid" || (origin !== null && !isOriginAllowedForCsrf(origin, req, config))) {
        throw new ValidationError(403, "CSRF_ORIGIN_MISMATCH", "Cross-origin session mutation blocked");
      }
    }
  });
}

export async function requireAuth(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.auth?.user) {
    throw new ValidationError(401, "AUTH_REQUIRED", "Authentication is required");
  }
}

export async function requireSession(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.auth?.user) {
    throw new ValidationError(401, "AUTH_REQUIRED", "Authentication is required");
  }
  if (req.auth.kind !== "session") {
    throw new ValidationError(
      403,
      "SESSION_REQUIRED",
      "A browser session is required for this account or security action",
    );
  }
}

export async function requireAdmin(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.auth?.user) {
    throw new ValidationError(401, "AUTH_REQUIRED", "Authentication is required");
  }
  if (req.auth.kind !== "session") {
    throw new ValidationError(
      403,
      "SESSION_REQUIRED",
      "A browser session is required for administrator actions",
    );
  }
  if (req.auth.user.role !== "admin") {
    throw new ValidationError(403, "ADMIN_REQUIRED", "Administrator privileges are required");
  }
}

export function requirePermission(permission: AdminPermission) {
  return async (req: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    if (!req.auth?.user) {
      throw new ValidationError(401, "AUTH_REQUIRED", "Authentication is required");
    }
    if (req.auth.kind !== "session") {
      throw new ValidationError(
        403,
        "SESSION_REQUIRED",
        "A browser session is required for administrator actions",
      );
    }
    if (!hasRolePermission(req.auth.user.role, permission)) {
      throw new ValidationError(
        403,
        "FORBIDDEN",
        `Insufficient permissions (requires ${permission})`,
      );
    }
  };
}

export function requireScope(scope: string) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!req.auth || req.auth.kind !== "api_key") {
      return;
    }
    if (req.auth.apiKey?.scopes.includes(scope)) {
      return;
    }
    return reply.code(403).send({
      error: {
        code: "INSUFFICIENT_SCOPE",
        message: `API key missing required scope: ${scope}`,
      },
    });
  };
}
