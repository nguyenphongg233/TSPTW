import crypto from "node:crypto";
import type { FastifyRequest } from "fastify";
import {
  UserPreferencesSchema,
  type AdminApiKeysListResponse,
  type AdminAuditLogsResponse,
  type AdminBillingOrdersListResponse,
  type AdminSharesListResponse,
  type AdminStatsResponse,
  type AdminUpdateUserRequest,
  type AdminUsersListResponse,
  type ApiKeyItem,
  type AuthMeResponse,
  type AuthUser,
  type BillingCycle,
  type BillingOrderItem,
  type BillingWebhookPayload,
  type ChangePasswordRequest,
  type CreateApiKeyRequest,
  type CreateApiKeyResponse,
  type CreateCheckoutResponse,
  type DeleteAccountRequest,
  type ExportUserDataResponse,
  type ListBillingOrdersResponse,
  type ListSecurityLogsResponse,
  type LoginRequest,
  type MfaDisableRequest,
  type MfaEnableResponse,
  type MfaSetupResponse,
  type OkMessageResponse,
  type PlanId,
  type PlanInfo,
  type RegisterRequest,
  type RevokeOtherSessionsResponse,
  type SessionItem,
  type SubscriptionMeResponse,
  type UpdateProfileRequest,
  type UpdateUserPreferencesRequest,
  type UsageSummary,
  type UserPreferences,
  type UserStatus,
} from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import type { ApiKeyRecord, AuthRepository, UserRecord } from "../db/auth-repository.js";
import { ValidationError } from "./inp-validator.js";
import type { Mailer } from "./mailer.js";
import {
  buildOtpauthUrl,
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  verifyTotpCode,
} from "./totp.js";

export type LoginResult =
  | { mfaRequired: false; user: AuthUser; sessionToken: string }
  | { mfaRequired: true; challengeToken: string; message: string };

export const SESSION_COOKIE_NAME = "tsptw_sid";
export const OAUTH_STATE_COOKIE_NAME = "tsptw_oauth_state";
export const OAUTH_CALLBACK_PATH = "/api/v1/auth/google/callback";

export interface AuthContext {
  kind: "guest" | "session" | "api_key";
  user: AuthUser | null;
  plan: PlanInfo;
  sessionTokenHash: string | null;
  apiKey: ApiKeyRecord | null;
  isLegacyAdminKey: boolean;
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
  error?: string;
}

export interface GoogleUserInfoResponse {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export type GoogleOAuthFetcher = {
  exchangeCode(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    clientId: string;
    clientSecret: string;
  }): Promise<GoogleTokenResponse>;
  fetchUserInfo(accessToken: string): Promise<GoogleUserInfoResponse>;
};

const OAUTH_FETCH_TIMEOUT_MS = 10_000;

const DEFAULT_GOOGLE_FETCHER: GoogleOAuthFetcher = {
  async exchangeCode({ code, codeVerifier, redirectUri, clientId, clientSecret }) {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => ({}))) as GoogleTokenResponse;
    if (!res.ok) {
      throw new ValidationError(
        401,
        "OAUTH_TOKEN_ERROR",
        json.error ?? "Failed to exchange Google OAuth authorization code",
      );
    }
    return json;
  },
  async fetchUserInfo(accessToken) {
    const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new ValidationError(401, "OAUTH_USERINFO_ERROR", "Failed to fetch Google user profile");
    }
    const json = (await res.json().catch(() => null)) as GoogleUserInfoResponse | null;
    if (!json || typeof json !== "object") {
      throw new ValidationError(401, "OAUTH_USERINFO_ERROR", "Invalid Google user profile response");
    }
    return json;
  },
};

export function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

export function hashIp(ip: string): string {
  return sha256Hex(ip || "127.0.0.1");
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const DUMMY_PASSWORD_HASH = `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$000102030405060708090a0b0c0d0e0f$${"00".repeat(SCRYPT_KEYLEN)}`;
const SESSION_TOUCH_INTERVAL_MS = 60_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      },
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  if (!storedHash) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number.parseInt(parts[1]!, 10);
  const r = Number.parseInt(parts[2]!, 10);
  const p = Number.parseInt(parts[3]!, 10);
  const salt = parts[4]!;
  const expectedHex = parts[5]!;
  if (
    !Number.isInteger(n) ||
    n <= 1 ||
    (n & (n - 1)) !== 0 ||
    n > 131072 ||
    !Number.isInteger(r) ||
    r <= 0 ||
    r > 16 ||
    !Number.isInteger(p) ||
    p <= 0 ||
    p > 8 ||
    salt.length === 0 ||
    expectedHex.length === 0 ||
    expectedHex.length % 2 !== 0 ||
    !/^[0-9a-f]+$/i.test(expectedHex)
  ) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (expectedBuf.length === 0) return false;

  const actualBuf = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expectedBuf.length, { N: n, r, p }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const rawVal = part.slice(eq + 1).trim();
    if (!key || key in out) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export interface CookieOptions {
  httpOnly?: boolean;
  sameSite?: "Lax" | "Strict" | "None";
  secure?: boolean;
  path?: string;
  maxAgeSec?: number;
}

export function serializeCookie(name: string, value: string, opts: CookieOptions = {}): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path ?? "/"}`);
  if (opts.maxAgeSec !== undefined) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeSec))}`);
  }
  if (opts.httpOnly !== false) {
    parts.push("HttpOnly");
  }
  parts.push(`SameSite=${opts.sameSite ?? "Lax"}`);
  if (opts.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function sanitizeNextPath(raw: string | undefined | null): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return "/";
  }
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/";
  }
  return trimmed;
}

export function toPublicUser(record: UserRecord): AuthUser {
  const {
    passwordHash: _passwordHash,
    failedLoginCount: _failedLoginCount,
    lockedUntil: _lockedUntil,
    ...rest
  } = record;
  return {
    ...rest,
    emailVerifiedAt: rest.emailVerifiedAt ?? null,
    mfaEnabled: Boolean(record.mfaEnabled),
  };
}

function toApiKeyItem(record: ApiKeyRecord): ApiKeyItem {
  return {
    id: record.id,
    name: record.name,
    keyPrefix: record.keyPrefix,
    scopes: record.scopes,
    lastUsedAt: record.lastUsedAt,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt,
    createdAt: record.createdAt,
  };
}

const PLAN_DISPLAY_ORDER: readonly PlanId[] = ["free", "starter", "pro", "enterprise"];
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCK_MINUTES = 15;

function currentYearMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

function currentDayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function base64UrlEncode(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function computePkceChallenge(verifier: string): string {
  const hash = crypto.createHash("sha256").update(verifier, "utf8").digest();
  return base64UrlEncode(hash);
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String((err as { code?: unknown }).code) : "";
  const msg = "message" in err ? String((err as { message?: unknown }).message) : "";
  return code.includes("UNIQUE") || msg.includes("UNIQUE constraint failed");
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const VALID_HOST_REGEX = /^(?:[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*|\[[0-9a-fA-F:]+\])(?::\d{1,5})?$/;
const AVATAR_PRESET_REGEX = /^preset:[a-zA-Z0-9_-]{1,64}$/;
const AVATAR_DATA_URL_REGEX = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LENGTH = 350_000;
const MAX_AVATAR_HTTP_URL_LENGTH = 2_048;

function validateAvatarUrl(avatarUrl: string): string {
  const trimmed = avatarUrl.trim();
  if (trimmed.length === 0) {
    throw new ValidationError(400, "INVALID_AVATAR_URL", "Avatar URL cannot be empty");
  }
  if (AVATAR_PRESET_REGEX.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("data:")) {
    if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH || !AVATAR_DATA_URL_REGEX.test(trimmed)) {
      throw new ValidationError(
        400,
        "INVALID_AVATAR_URL",
        "Data URL avatars must be base64-encoded PNG, JPEG, WebP, or GIF images up to 350,000 characters",
      );
    }
    return trimmed;
  }
  if (trimmed.length <= MAX_AVATAR_HTTP_URL_LENGTH) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return trimmed;
      }
    } catch {
      // Fall through to ValidationError below.
    }
  }
  throw new ValidationError(
    400,
    "INVALID_AVATAR_URL",
    "Avatar URL must be an http(s) URL, preset:<slug>, or base64 image data URL",
  );
}

function resolveTrustedOriginParts(req: FastifyRequest, trustProxy: boolean): {
  proto: "http" | "https";
  host: string;
} {
  const rawProto = trustProxy ? req.headers["x-forwarded-proto"] : undefined;
  const protoCandidate =
    typeof rawProto === "string"
      ? rawProto.split(",")[0]?.trim().toLowerCase()
      : Array.isArray(rawProto)
        ? rawProto[0]?.split(",")[0]?.trim().toLowerCase()
        : undefined;
  const proto: "http" | "https" =
    protoCandidate === "https" || protoCandidate === "http"
      ? protoCandidate
      : req.protocol === "https"
        ? "https"
        : "http";

  const rawHost = (trustProxy ? req.headers["x-forwarded-host"] : undefined) ?? req.headers.host;
  const hostCandidate =
    typeof rawHost === "string"
      ? rawHost.split(",")[0]?.trim()
      : Array.isArray(rawHost)
        ? rawHost[0]?.split(",")[0]?.trim()
        : undefined;
  const host =
    hostCandidate && VALID_HOST_REGEX.test(hostCandidate) ? hostCandidate : "localhost:4000";

  return { proto, host };
}

interface OAuthStatePayload {
  state: string;
  verifier: string;
  next: string;
  exp: number;
}

function isLegacyAdminHeaderValid(req: FastifyRequest, adminApiKey: string | null): boolean {
  if (!adminApiKey) return false;
  const headerVal = req.headers["x-tsptw-admin-key"];
  if (typeof headerVal !== "string" || headerVal.length === 0) return false;
  return timingSafeStringEqual(adminApiKey, headerVal);
}

export class AuthService {
  private readonly googleFetcher: GoogleOAuthFetcher;
  private readonly mailer?: Mailer;

  constructor(
    private readonly authRepo: AuthRepository,
    private readonly config: ApiConfig,
    options: { googleFetcher?: GoogleOAuthFetcher; mailer?: Mailer } = {},
  ) {
    this.googleFetcher = options.googleFetcher ?? DEFAULT_GOOGLE_FETCHER;
    this.mailer = options.mailer;
  }

  private dispatchMail(msg: { to: string; subject: string; text: string; html?: string }): void {
    if (!this.mailer) return;
    try {
      void this.mailer.sendMail(msg).catch(() => {});
    } catch {
      // Mailer failures must not block auth flows.
    }
  }

  isGoogleOAuthEnabled(): boolean {
    return Boolean(this.config.googleClientId && this.config.googleClientSecret);
  }

  async seedAdminIfConfigured(): Promise<void> {
    if (!this.config.adminSeedEmail || !this.config.adminSeedPassword) return;
    const existing = this.authRepo.findUserByEmail(this.config.adminSeedEmail);
    if (existing) return;

    const passwordHash = await hashPassword(this.config.adminSeedPassword);
    try {
      const created = this.authRepo.createUser({
        email: this.config.adminSeedEmail,
        passwordHash,
        displayName: "Platform Admin",
        role: "admin",
        planId: "enterprise",
        status: "active",
      });
      this.authRepo.appendAuditLog({
        actorUserId: created.id,
        action: "admin.seed",
        targetType: "user",
        targetId: created.id,
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) return;
      throw err;
    }
  }

  private issueSession(userId: string, meta: RequestMeta): string {
    const rawToken = base64UrlEncode(crypto.randomBytes(32));
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(
      Date.now() + this.config.sessionTtlDays * 24 * 60 * 60 * 1000,
    ).toISOString();
    this.authRepo.createSession({
      tokenHash,
      userId,
      expiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return rawToken;
  }

  buildAuthContextForUser(
    user: AuthUser,
    rawSessionToken: string | null,
    isLegacyAdminKey: boolean,
  ): AuthContext {
    return {
      kind: "session",
      user,
      plan: this.authRepo.getPlanById(user.planId),
      sessionTokenHash: rawSessionToken ? sha256Hex(rawSessionToken) : null,
      apiKey: null,
      isLegacyAdminKey,
    };
  }

  buildGuestAuthContext(isLegacyAdminKey: boolean): AuthContext {
    return {
      kind: "guest",
      user: null,
      plan: this.authRepo.getPlanById("guest"),
      sessionTokenHash: null,
      apiKey: null,
      isLegacyAdminKey,
    };
  }

  async register(
    input: RegisterRequest,
    meta: RequestMeta,
  ): Promise<{ user: AuthUser; sessionToken: string }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = this.authRepo.findUserByEmail(normalizedEmail);
    if (existing) {
      throw new ValidationError(
        409,
        "EMAIL_ALREADY_REGISTERED",
        "An account with this email already exists",
      );
    }

    const passwordHash = await hashPassword(input.password);
    let created: UserRecord;
    try {
      created = this.authRepo.createUser({
        email: normalizedEmail,
        passwordHash,
        displayName: input.displayName.trim(),
        role: "user",
        planId: "free",
        status: "active",
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ValidationError(
          409,
          "EMAIL_ALREADY_REGISTERED",
          "An account with this email already exists",
        );
      }
      throw err;
    }

    const sessionToken = this.issueSession(created.id, meta);
    this.authRepo.appendAuditLog({
      actorUserId: created.id,
      action: "auth.register",
      targetType: "user",
      targetId: created.id,
      ip: meta.ip,
    });
    return { user: toPublicUser(created), sessionToken };
  }

  async login(input: LoginRequest, meta: RequestMeta): Promise<LoginResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const record = this.authRepo.findUserByEmail(normalizedEmail);
    if (!record) {
      await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
      this.authRepo.appendAuditLog({
        actorUserId: null,
        action: "auth.login_failed",
        targetType: "email",
        targetId: normalizedEmail,
        meta: { reason: "unknown_email" },
        ip: meta.ip,
      });
      throw new ValidationError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    if (record.lockedUntil) {
      const lockedUntilMs = Date.parse(record.lockedUntil);
      if (Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now()) {
        const retryAfterSec = Math.max(1, Math.ceil((lockedUntilMs - Date.now()) / 1000));
        throw new ValidationError(
          423,
          "ACCOUNT_LOCKED",
          "Account temporarily locked due to too many failed sign-in attempts.",
          { retryAfterSec },
        );
      }
    }

    const ok = await verifyPassword(input.password, record.passwordHash);
    if (!ok) {
      const lockState = this.authRepo.recordFailedLogin(
        record.id,
        MAX_FAILED_LOGIN_ATTEMPTS,
        LOGIN_LOCK_MINUTES,
      );
      this.authRepo.appendAuditLog({
        actorUserId: record.id,
        action: "auth.login_failed",
        targetType: "user",
        targetId: record.id,
        meta: { reason: "invalid_password", failedLoginCount: lockState.failedLoginCount },
        ip: meta.ip,
      });
      if (lockState.justLocked) {
        this.authRepo.appendAuditLog({
          actorUserId: record.id,
          action: "auth.login_locked",
          targetType: "user",
          targetId: record.id,
          meta: {
            failedLoginCount: lockState.failedLoginCount,
            lockedUntil: lockState.lockedUntil,
          },
          ip: meta.ip,
        });
        const retryAfterSec = lockState.lockedUntil
          ? Math.max(1, Math.ceil((Date.parse(lockState.lockedUntil) - Date.now()) / 1000))
          : LOGIN_LOCK_MINUTES * 60;
        throw new ValidationError(
          423,
          "ACCOUNT_LOCKED",
          "Account temporarily locked due to too many failed sign-in attempts.",
          { retryAfterSec },
        );
      }
      throw new ValidationError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    if (record.status === "suspended") {
      this.authRepo.appendAuditLog({
        actorUserId: record.id,
        action: "auth.login_failed",
        targetType: "user",
        targetId: record.id,
        meta: { reason: "suspended" },
        ip: meta.ip,
      });
      throw new ValidationError(403, "ACCOUNT_SUSPENDED", "This account has been suspended");
    }

    this.authRepo.resetLoginFailures(record.id);

    if (record.mfaEnabled) {
      const challengeToken = base64UrlEncode(crypto.randomBytes(32));
      const expiresAt = new Date(Date.now() + MFA_CHALLENGE_TTL_MS).toISOString();
      this.authRepo.createMfaChallenge(sha256Hex(challengeToken), record.id, expiresAt);
      this.authRepo.appendAuditLog({
        actorUserId: record.id,
        action: "auth.mfa_challenge",
        targetType: "user",
        targetId: record.id,
        ip: meta.ip,
      });
      return {
        mfaRequired: true,
        challengeToken,
        message: "Enter your 6-digit authenticator code or a recovery code.",
      };
    }

    const sessionToken = this.issueSession(record.id, meta);
    this.authRepo.appendAuditLog({
      actorUserId: record.id,
      action: "auth.login",
      targetType: "user",
      targetId: record.id,
      ip: meta.ip,
    });
    return { mfaRequired: false, user: toPublicUser(record), sessionToken };
  }

  private safeDecryptMfaSecret(secretEncrypted: string): string {
    try {
      return decryptSecret(secretEncrypted, this.config.cookieSecret);
    } catch {
      throw new ValidationError(
        500,
        "MFA_KEY_MISMATCH",
        "Could not decrypt MFA secret. Ensure COOKIE_SECRET has not changed.",
      );
    }
  }

  private verifyMfaFactor(userId: string, code: string): "totp" | "recovery" | null {
    const mfa = this.authRepo.getUserMfa(userId);
    if (!mfa || !mfa.enabled) return null;
    const secret = this.safeDecryptMfaSecret(mfa.secretEncrypted);
    if (verifyTotpCode(secret, code)) {
      return "totp";
    }
    const normalizedRecovery = normalizeRecoveryCode(code);
    if (
      normalizedRecovery.length > 0 &&
      this.authRepo.consumeRecoveryCode(userId, sha256Hex(normalizedRecovery))
    ) {
      return "recovery";
    }
    return null;
  }

  verifyMfaLogin(
    challengeToken: string,
    code: string,
    ip: string | null,
    userAgent: string | null,
    isLegacyAdminKey = false,
  ): { sessionToken: string; me: AuthMeResponse } {
    const challengeHash = sha256Hex(challengeToken);
    const activeChallenge = this.authRepo.findActiveMfaChallenge(challengeHash);
    if (!activeChallenge) {
      throw new ValidationError(
        401,
        "INVALID_MFA_CHALLENGE",
        "MFA challenge is invalid or has expired.",
      );
    }

    const record = this.authRepo.findUserById(activeChallenge.userId);
    if (!record || record.status !== "active") {
      throw new ValidationError(
        403,
        "ACCOUNT_SUSPENDED",
        "This account is inactive or has been suspended.",
      );
    }

    const factor = this.verifyMfaFactor(record.id, code);
    if (!factor) {
      this.authRepo.appendAuditLog({
        actorUserId: record.id,
        action: "auth.mfa_failed",
        targetType: "user",
        targetId: record.id,
        ip,
      });
      throw new ValidationError(
        401,
        "INVALID_MFA_CODE",
        "Invalid authenticator code or recovery code.",
      );
    }

    const consumed = this.authRepo.consumeMfaChallenge(challengeHash);
    if (!consumed) {
      throw new ValidationError(
        401,
        "INVALID_MFA_CHALLENGE",
        "MFA challenge is invalid or has expired.",
      );
    }

    const publicUser = toPublicUser(record);
    const sessionToken = this.issueSession(record.id, { ip, userAgent });
    this.authRepo.appendAuditLog({
      actorUserId: record.id,
      action: "auth.login",
      targetType: "user",
      targetId: record.id,
      meta: { mfaFactor: factor },
      ip,
    });
    const sessionAuth = this.buildAuthContextForUser(publicUser, sessionToken, isLegacyAdminKey);
    const me = this.buildMeResponse(sessionAuth, ip ?? "127.0.0.1");
    return { sessionToken, me };
  }

  setupMfa(user: AuthUser): MfaSetupResponse {
    const existing = this.authRepo.getUserMfa(user.id);
    if (existing?.enabled) {
      throw new ValidationError(
        409,
        "MFA_ALREADY_ENABLED",
        "Two-factor authentication is already enabled. Disable it first to reconfigure.",
      );
    }
    const secret = generateBase32Secret(20);
    const secretEncrypted = encryptSecret(secret, this.config.cookieSecret);
    this.authRepo.upsertPendingMfaSecret(user.id, secretEncrypted);
    return {
      secret,
      otpauthUrl: buildOtpauthUrl(user.email, secret),
    };
  }

  enableMfa(user: AuthUser, code: string, ip: string | null): MfaEnableResponse {
    const mfa = this.authRepo.getUserMfa(user.id);
    if (!mfa) {
      throw new ValidationError(
        400,
        "MFA_NOT_INITIALIZED",
        "Start MFA setup before enabling two-factor authentication.",
      );
    }
    const secret = this.safeDecryptMfaSecret(mfa.secretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      throw new ValidationError(
        400,
        "INVALID_MFA_CODE",
        "Invalid 6-digit authenticator code.",
      );
    }
    const recoveryCodes = generateRecoveryCodes(8);
    const codeHashes = recoveryCodes.map((c) => sha256Hex(normalizeRecoveryCode(c)));
    this.authRepo.enableMfaWithRecoveryCodes(user.id, codeHashes);
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "auth.mfa_enabled",
      targetType: "user",
      targetId: user.id,
      ip,
    });
    return { ok: true, recoveryCodes };
  }

  async disableMfa(
    user: AuthUser,
    input: MfaDisableRequest,
    ip: string | null,
  ): Promise<{ ok: boolean }> {
    const record = this.authRepo.findUserById(user.id);
    if (!record) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    if (record.passwordHash) {
      if (!input.password) {
        throw new ValidationError(
          400,
          "PASSWORD_REQUIRED",
          "Password is required to disable two-factor authentication.",
        );
      }
      const ok = await verifyPassword(input.password, record.passwordHash);
      if (!ok) {
        throw new ValidationError(401, "INVALID_CREDENTIALS", "Password is incorrect");
      }
    }
    const factor = this.verifyMfaFactor(user.id, input.code);
    if (!factor) {
      throw new ValidationError(
        401,
        "INVALID_MFA_CODE",
        "Invalid authenticator code or recovery code.",
      );
    }
    this.authRepo.disableUserMfa(user.id);
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "auth.mfa_disabled",
      targetType: "user",
      targetId: user.id,
      meta: { factor },
      ip,
    });
    return { ok: true };
  }

  listSecurityLogs(userId: string): ListSecurityLogsResponse {
    return {
      items: this.authRepo.listSecurityLogsForUser(userId, 30),
    };
  }

  logout(rawToken: string | null, actorUserId: string | null, meta: RequestMeta): void {
    if (rawToken) {
      this.authRepo.revokeSession(sha256Hex(rawToken));
    }
    if (actorUserId) {
      this.authRepo.appendAuditLog({
        actorUserId,
        action: "auth.logout",
        targetType: "user",
        targetId: actorUserId,
        ip: meta.ip,
      });
    }
  }

  async changePassword(
    userId: string,
    input: ChangePasswordRequest,
    keepSessionTokenHash: string | null,
    meta: RequestMeta,
  ): Promise<void> {
    const record = this.authRepo.findUserById(userId);
    if (!record) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    if (record.passwordHash) {
      if (!input.currentPassword) {
        throw new ValidationError(
          400,
          "CURRENT_PASSWORD_REQUIRED",
          "Current password is required",
        );
      }
      const ok = await verifyPassword(input.currentPassword, record.passwordHash);
      if (!ok) {
        this.authRepo.appendAuditLog({
          actorUserId: userId,
          action: "auth.password_change_failed",
          targetType: "user",
          targetId: userId,
          ip: meta.ip,
        });
        throw new ValidationError(401, "INVALID_CREDENTIALS", "Current password is incorrect");
      }
    }

    const nextHash = await hashPassword(input.newPassword);
    this.authRepo.updateUserPassword(userId, nextHash);
    this.authRepo.revokeOtherSessions(userId, keepSessionTokenHash);
    this.authRepo.appendAuditLog({
      actorUserId: userId,
      action: "auth.password_change",
      targetType: "user",
      targetId: userId,
      ip: meta.ip,
    });
  }

  getAuthContextFromRequest(req: FastifyRequest): AuthContext {
    const isLegacyAdminKey = isLegacyAdminHeaderValid(req, this.config.adminApiKey);

    const authHeader = req.headers.authorization;
    if (typeof authHeader === "string") {
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      const token = match?.[1]?.trim();
      if (token && token.startsWith("sk_live_")) {
        const keyRecord = this.authRepo.findActiveApiKeyByHash(sha256Hex(token));
        if (!keyRecord) {
          throw new ValidationError(
            401,
            "INVALID_API_KEY",
            "API key is invalid, revoked, or expired",
          );
        }
        const user = this.authRepo.findUserById(keyRecord.userId);
        if (!user || user.status !== "active") {
          throw new ValidationError(
            401,
            "INVALID_API_KEY",
            "API key owner account is inactive or suspended",
          );
        }
        this.authRepo.touchApiKey(keyRecord.id);
        return {
          kind: "api_key",
          user: toPublicUser(user),
          plan: this.authRepo.getPlanById(user.planId),
          sessionTokenHash: null,
          apiKey: keyRecord,
          isLegacyAdminKey,
        };
      }
    }

    const cookies = parseCookies(req.headers.cookie);
    const rawSid = cookies[SESSION_COOKIE_NAME];
    if (rawSid && rawSid.length > 0) {
      const tokenHash = sha256Hex(rawSid);
      const session = this.authRepo.findValidSession(tokenHash);
      if (session) {
        const user = this.authRepo.findUserById(session.userId);
        if (user && user.status === "active") {
          const lastSeenMs = Date.parse(session.lastSeenAt);
          if (!Number.isFinite(lastSeenMs) || Date.now() - lastSeenMs > SESSION_TOUCH_INTERVAL_MS) {
            this.authRepo.touchSession(tokenHash);
          }
          return {
            kind: "session",
            user: toPublicUser(user),
            plan: this.authRepo.getPlanById(user.planId),
            sessionTokenHash: tokenHash,
            apiKey: null,
            isLegacyAdminKey,
          };
        }
      }
    }

    return this.buildGuestAuthContext(isLegacyAdminKey);
  }

  buildMeResponse(auth: AuthContext, ip: string): AuthMeResponse {
    let usage: UsageSummary;
    if (auth.user) {
      const ym = currentYearMonth();
      const monthly = this.authRepo.getUserMonthlyUsage(auth.user.id, ym);
      usage = {
        period: ym,
        periodType: "month",
        solvesUsed: monthly.solvesCount,
        solvesLimit: auth.plan.monthlySolveLimit,
        cpuSecondsUsed: monthly.cpuSecondsUsed,
        geoRoutesUsed: monthly.geoRoutesCount,
      };
    } else {
      const dayKey = currentDayKey();
      const ipHash = hashIp(ip);
      const dailyCount = this.authRepo.getGuestDailyUsage(ipHash, dayKey);
      usage = {
        period: dayKey,
        periodType: "day",
        solvesUsed: dailyCount,
        solvesLimit: auth.plan.dailySolveLimit,
        cpuSecondsUsed: 0,
        geoRoutesUsed: 0,
      };
    }

    return {
      authenticated: auth.user !== null,
      user: auth.user,
      plan: auth.plan,
      usage,
      googleOAuthEnabled: this.isGoogleOAuthEnabled(),
      guestSolveEnabled: this.config.allowGuestSolve,
    };
  }

  resolveGoogleRedirectUri(req: FastifyRequest): string {
    if (this.config.googleRedirectUri) {
      return this.config.googleRedirectUri;
    }
    const { proto, host } = resolveTrustedOriginParts(req, this.config.trustProxy);
    return `${proto}://${host}${OAUTH_CALLBACK_PATH}`;
  }

  resolveWebRedirectUrl(req: FastifyRequest, nextPath: string): string {
    const safePath = sanitizeNextPath(nextPath);
    if (this.config.webBaseUrl.length > 0) {
      return `${this.config.webBaseUrl}${safePath}`;
    }
    const { proto, host } = resolveTrustedOriginParts(req, this.config.trustProxy);
    return `${proto}://${host}${safePath}`;
  }

  private signStatePayload(payload: OAuthStatePayload): string {
    const jsonB64 = base64UrlEncode(Buffer.from(JSON.stringify(payload), "utf8"));
    const sig = base64UrlEncode(
      crypto.createHmac("sha256", this.config.cookieSecret).update(jsonB64, "utf8").digest(),
    );
    return `${jsonB64}.${sig}`;
  }

  private verifySignedStatePayload(raw: string | undefined): OAuthStatePayload | null {
    if (!raw) return null;
    const dot = raw.indexOf(".");
    if (dot <= 0) return null;
    const jsonB64 = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", this.config.cookieSecret).update(jsonB64, "utf8").digest(),
    );
    if (!timingSafeStringEqual(sig, expectedSig)) {
      return null;
    }
    try {
      const padded = jsonB64.replace(/-/g, "+").replace(/_/g, "/");
      const parsed = JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as OAuthStatePayload;
      if (!parsed || typeof parsed.state !== "string" || typeof parsed.verifier !== "string") {
        return null;
      }
      if (typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  buildGoogleAuthorizeUrl(
    req: FastifyRequest,
    rawNext: string | undefined,
  ): { authorizeUrl: string; stateCookieValue: string } {
    if (!this.config.googleClientId || !this.config.googleClientSecret) {
      throw new ValidationError(
        503,
        "GOOGLE_OAUTH_NOT_CONFIGURED",
        "Google OAuth is not configured on this server",
      );
    }

    const state = base64UrlEncode(crypto.randomBytes(24));
    const verifier = base64UrlEncode(crypto.randomBytes(32));
    const challenge = computePkceChallenge(verifier);
    const next = sanitizeNextPath(rawNext);
    const redirectUri = this.resolveGoogleRedirectUri(req);

    const stateCookieValue = this.signStatePayload({
      state,
      verifier,
      next,
      exp: Date.now() + 10 * 60 * 1000,
    });

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", this.config.googleClientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("prompt", "select_account");

    return {
      authorizeUrl: url.toString(),
      stateCookieValue,
    };
  }

  async completeGoogleCallback(
    req: FastifyRequest,
    params: { code: string | undefined; state: string | undefined; stateCookieValue: string | undefined },
    meta: RequestMeta,
  ): Promise<{ sessionToken: string; nextPath: string }> {
    if (!this.config.googleClientId || !this.config.googleClientSecret) {
      throw new ValidationError(
        503,
        "GOOGLE_OAUTH_NOT_CONFIGURED",
        "Google OAuth is not configured on this server",
      );
    }
    const payload = this.verifySignedStatePayload(params.stateCookieValue);
    if (
      !payload ||
      !params.state ||
      !params.code ||
      !timingSafeStringEqual(payload.state, params.state)
    ) {
      throw new ValidationError(400, "INVALID_OAUTH_STATE", "Invalid or expired OAuth state");
    }

    const redirectUri = this.resolveGoogleRedirectUri(req);
    const tokenRes = await this.googleFetcher.exchangeCode({
      code: params.code,
      codeVerifier: payload.verifier,
      redirectUri,
      clientId: this.config.googleClientId,
      clientSecret: this.config.googleClientSecret,
    });
    if (!tokenRes.access_token) {
      throw new ValidationError(401, "OAUTH_TOKEN_ERROR", "Missing Google access token");
    }

    const profile = await this.googleFetcher.fetchUserInfo(tokenRes.access_token);
    const normalizedEmail =
      typeof profile.email === "string" ? profile.email.trim().toLowerCase() : "";
    if (!profile.sub || !normalizedEmail) {
      throw new ValidationError(
        400,
        "OAUTH_PROFILE_INCOMPLETE",
        "Google profile did not return a verified email address",
      );
    }
    if (profile.email_verified !== true) {
      throw new ValidationError(403, "EMAIL_NOT_VERIFIED", "Google email address is not verified");
    }

    const existingOAuth = this.authRepo.findOAuthAccount("google", profile.sub);
    let user: UserRecord | null = null;
    if (existingOAuth) {
      user = this.authRepo.findUserById(existingOAuth.userId);
      if (user && user.status === "suspended") {
        this.authRepo.appendAuditLog({
          actorUserId: user.id,
          action: "auth.oauth_google_failed",
          targetType: "user",
          targetId: user.id,
          meta: { reason: "suspended" },
          ip: meta.ip,
        });
        throw new ValidationError(403, "ACCOUNT_SUSPENDED", "This account has been suspended");
      }
    }

    if (!user) {
      const byEmail = this.authRepo.findUserByEmail(normalizedEmail);
      if (byEmail) {
        if (byEmail.status === "suspended") {
          this.authRepo.appendAuditLog({
            actorUserId: byEmail.id,
            action: "auth.oauth_google_failed",
            targetType: "user",
            targetId: byEmail.id,
            meta: { reason: "suspended" },
            ip: meta.ip,
          });
          throw new ValidationError(403, "ACCOUNT_SUSPENDED", "This account has been suspended");
        }
        user = byEmail;
        if (profile.picture) {
          this.authRepo.updateUserProfileAvatar(user.id, profile.picture);
        }
      } else {
        user = this.authRepo.createUser({
          email: normalizedEmail,
          passwordHash: null,
          displayName: profile.name?.trim() || normalizedEmail.split("@")[0] || "TSPTW User",
          avatarUrl: profile.picture ?? null,
          role: "user",
          planId: "free",
          status: "active",
        });
      }
      this.authRepo.linkOAuthAccount({
        userId: user.id,
        provider: "google",
        providerUserId: profile.sub,
        email: normalizedEmail,
      });
    }

    if (user.status === "suspended") {
      throw new ValidationError(403, "ACCOUNT_SUSPENDED", "This account has been suspended");
    }

    const sessionToken = this.issueSession(user.id, meta);
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "auth.oauth_google",
      targetType: "user",
      targetId: user.id,
      ip: meta.ip,
    });
    return {
      sessionToken,
      nextPath: sanitizeNextPath(payload.next),
    };
  }

  listApiKeys(userId: string): ApiKeyItem[] {
    return this.authRepo.listApiKeysByUser(userId).map(toApiKeyItem);
  }

  createApiKey(user: AuthUser, input: CreateApiKeyRequest, ip: string | null): CreateApiKeyResponse {
    const plan = this.authRepo.getPlanById(user.planId);
    const activeCount = this.authRepo.countActiveApiKeysByUser(user.id);
    if (plan.maxApiKeys === 0 || activeCount >= plan.maxApiKeys) {
      throw new ValidationError(
        403,
        "API_KEY_LIMIT_EXCEEDED",
        `Your ${plan.name} plan allows at most ${plan.maxApiKeys} active API keys`,
      );
    }

    const rawKey = `sk_live_${crypto.randomBytes(24).toString("hex")}`;
    const keyPrefix = rawKey.slice(0, 14);
    const keyHash = sha256Hex(rawKey);
    const expiresAt =
      input.expiresInDays !== undefined && input.expiresInDays !== null
        ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
        : null;
    const scopes =
      input.scopes && input.scopes.length > 0 ? input.scopes : ["solve:write", "jobs:read"];

    const record = this.authRepo.createApiKey({
      id: crypto.randomUUID(),
      userId: user.id,
      name: input.name,
      keyPrefix,
      keyHash,
      scopes,
      expiresAt,
    });
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "api_key.create",
      targetType: "api_key",
      targetId: record.id,
      meta: { name: record.name, keyPrefix: record.keyPrefix, scopes: record.scopes },
      ip,
    });
    return { apiKey: toApiKeyItem(record), rawKey };
  }

  revokeApiKey(user: AuthUser, keyId: string, ip: string | null): void {
    const revoked = this.authRepo.revokeApiKey(keyId, user.id);
    if (!revoked) {
      throw new ValidationError(404, "API_KEY_NOT_FOUND", "API key not found or already revoked");
    }
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "api_key.revoke",
      targetType: "api_key",
      targetId: keyId,
      ip,
    });
  }

  rotateApiKey(user: AuthUser, keyId: string, ip: string | null): CreateApiKeyResponse {
    const existing = this.authRepo.findApiKeyByIdAndUser(keyId, user.id);
    if (!existing || existing.revokedAt !== null) {
      throw new ValidationError(404, "API_KEY_NOT_FOUND", "API key not found or already revoked");
    }

    const isExpired = existing.expiresAt !== null && Date.parse(existing.expiresAt) <= Date.now();
    const plan = this.authRepo.getPlanById(user.planId);
    const activeAfterRevoke = this.authRepo.countActiveApiKeysByUser(user.id) - (isExpired ? 0 : 1);
    if (plan.maxApiKeys === 0 || activeAfterRevoke >= plan.maxApiKeys) {
      throw new ValidationError(
        403,
        "API_KEY_LIMIT_EXCEEDED",
        `Your ${plan.name} plan allows at most ${plan.maxApiKeys} active API keys`,
      );
    }

    this.authRepo.revokeApiKey(keyId, user.id);

    const rawKey = `sk_live_${crypto.randomBytes(24).toString("hex")}`;
    const keyPrefix = rawKey.slice(0, 14);
    const keyHash = sha256Hex(rawKey);
    const record = this.authRepo.createApiKey({
      id: crypto.randomUUID(),
      userId: user.id,
      name: existing.name,
      keyPrefix,
      keyHash,
      scopes: existing.scopes,
      expiresAt: isExpired ? null : existing.expiresAt,
    });
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "api_key.rotate",
      targetType: "api_key",
      targetId: record.id,
      meta: { previousKeyId: keyId, name: record.name, keyPrefix: record.keyPrefix },
      ip,
    });
    return { apiKey: toApiKeyItem(record), rawKey };
  }

  listSessions(userId: string, currentSessionTokenHash: string | null): SessionItem[] {
    return this.authRepo.listActiveSessionsByUser(userId).map((session) => ({
      id: session.tokenHash.slice(0, 16),
      ipAddress: session.ip,
      userAgent: session.userAgent,
      createdAt: session.createdAt,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
      isCurrent: Boolean(currentSessionTokenHash && session.tokenHash === currentSessionTokenHash),
    }));
  }

  revokeSession(userId: string, sessionIdPrefix: string, ip: string | null): void {
    const revoked = this.authRepo.deleteSessionByPrefix(userId, sessionIdPrefix);
    if (!revoked) {
      throw new ValidationError(404, "SESSION_NOT_FOUND", "Session was not found");
    }
    this.authRepo.appendAuditLog({
      actorUserId: userId,
      action: "session.revoke",
      targetType: "session",
      targetId: sessionIdPrefix,
      ip,
    });
  }

  updateProfile(user: AuthUser, input: UpdateProfileRequest, ip: string | null): AuthUser {
    const nextAvatarUrl =
      input.avatarUrl === undefined
        ? undefined
        : input.avatarUrl === null
          ? null
          : validateAvatarUrl(input.avatarUrl);
    const updated = this.authRepo.updateUserProfile(user.id, {
      displayName: input.displayName,
      avatarUrl: nextAvatarUrl,
    });
    if (!updated) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "auth.profile_update",
      targetType: "user",
      targetId: user.id,
      meta: { displayName: updated.displayName, avatarChanged: input.avatarUrl !== undefined },
      ip,
    });
    return toPublicUser(updated);
  }

  revokeOtherSessions(
    userId: string,
    currentSessionTokenHash: string | null,
    ip: string | null,
  ): RevokeOtherSessionsResponse {
    const revokedCount = this.authRepo.revokeOtherSessionsWithCount(
      userId,
      currentSessionTokenHash,
    );
    this.authRepo.appendAuditLog({
      actorUserId: userId,
      action: "session.revoke_others",
      targetType: "user",
      targetId: userId,
      meta: { revokedCount },
      ip,
    });
    return { ok: true, revokedCount };
  }

  getUserPreferences(userId: string): UserPreferences {
    const raw = this.authRepo.getUserPreferencesJson(userId);
    if (!raw) {
      return UserPreferencesSchema.parse({});
    }
    try {
      const parsed = UserPreferencesSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : UserPreferencesSchema.parse({});
    } catch {
      return UserPreferencesSchema.parse({});
    }
  }

  updateUserPreferences(userId: string, patch: UpdateUserPreferencesRequest): UserPreferences {
    const current = this.getUserPreferences(userId);
    const definedPatch = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    );
    const next = UserPreferencesSchema.parse({ ...current, ...definedPatch });
    this.authRepo.saveUserPreferencesJson(userId, JSON.stringify(next));
    return next;
  }

  exportUserData(user: AuthUser, ip: string | null): ExportUserDataResponse {
    const freshUser = this.authRepo.findUserById(user.id);
    if (!freshUser) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    const plan = this.authRepo.getPlanById(freshUser.planId);
    const ym = currentYearMonth();
    const monthly = this.authRepo.getUserMonthlyUsage(user.id, ym);
    const usage: UsageSummary = {
      period: ym,
      periodType: "month",
      solvesUsed: monthly.solvesCount,
      solvesLimit: plan.monthlySolveLimit,
      cpuSecondsUsed: monthly.cpuSecondsUsed,
      geoRoutesUsed: monthly.geoRoutesCount,
    };
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "auth.export_data",
      targetType: "user",
      targetId: user.id,
      ip,
    });
    return {
      exportedAt: new Date().toISOString(),
      user: toPublicUser(freshUser),
      plan,
      preferences: this.getUserPreferences(user.id),
      usage,
      apiKeys: this.listApiKeys(user.id),
      recentJobsCount: this.authRepo.countJobsByUser(user.id),
    };
  }

  async deleteAccount(
    user: AuthUser,
    input: DeleteAccountRequest,
    ip: string | null,
  ): Promise<{ ok: boolean }> {
    if (input.confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
      throw new ValidationError(
        400,
        "EMAIL_CONFIRMATION_MISMATCH",
        "Confirmation email does not match your account email",
      );
    }
    const record = this.authRepo.findUserById(user.id);
    if (!record) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    if (record.passwordHash) {
      if (!input.password) {
        throw new ValidationError(
          401,
          "INVALID_PASSWORD",
          "Password is required to delete this account",
        );
      }
      const ok = await verifyPassword(input.password, record.passwordHash);
      if (!ok) {
        throw new ValidationError(401, "INVALID_PASSWORD", "Password is incorrect");
      }
    }
    if (record.role === "admin" && this.authRepo.countActiveAdmins() <= 1) {
      throw new ValidationError(
        400,
        "LAST_ADMIN_CANNOT_DELETE",
        "Cannot delete the last active administrator account",
      );
    }
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "auth.account_deleted",
      targetType: "user",
      targetId: user.id,
      ip,
    });
    this.authRepo.deleteUserAccount(user.id);
    return { ok: true };
  }

  listPlans(): PlanInfo[] {
    const plans = this.authRepo.listPlans().filter((p) => p.id !== "guest");
    return plans.sort((a, b) => {
      const idxA = PLAN_DISPLAY_ORDER.indexOf(a.id);
      const idxB = PLAN_DISPLAY_ORDER.indexOf(b.id);
      return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
    });
  }

  getSubscriptionMe(user: AuthUser): SubscriptionMeResponse {
    return {
      plan: this.authRepo.getPlanById(user.planId),
      subscription: this.authRepo.getActiveSubscriptionByUser(user.id),
    };
  }

  changePlan(
    user: AuthUser,
    planId: "free" | "starter" | "pro" | "enterprise",
    ip: string | null,
  ): SubscriptionMeResponse {
    if (!this.config.allowSelfServePlanSwitch && planId !== "free" && user.role !== "admin") {
      throw new ValidationError(
        403,
        "USE_CHECKOUT_FLOW",
        "Direct self-serve switching to paid plans is disabled. Please use checkout.",
      );
    }
    const subscription = this.authRepo.upsertSubscriptionAndPlan(user.id, planId, "self_serve");
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "subscription.change",
      targetType: "user",
      targetId: user.id,
      meta: { previousPlanId: user.planId, nextPlanId: planId },
      ip,
    });
    return {
      plan: this.authRepo.getPlanById(planId),
      subscription,
    };
  }

  createCheckoutOrder(
    user: AuthUser,
    planId: "starter" | "pro" | "enterprise",
    billingCycleOrIp: BillingCycle | string | null = "monthly",
    maybeIp?: string | null,
  ): CreateCheckoutResponse {
    const billingCycle: BillingCycle = billingCycleOrIp === "annual" ? "annual" : "monthly";
    const ip =
      billingCycleOrIp === "annual" || billingCycleOrIp === "monthly"
        ? (maybeIp ?? null)
        : billingCycleOrIp;
    const plan = this.authRepo.getPlanById(planId);
    const discountedMonthly = Math.round((plan.priceVndMonth * 0.8) / 1000) * 1000;
    const amountVnd =
      billingCycle === "annual" && plan.priceVndMonth > 0
        ? discountedMonthly * 12
        : plan.priceVndMonth;
    const paymentCode = `TSPTW${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const hasVietQr = Boolean(
      this.config.vietqrBankId && this.config.vietqrAccountNo && amountVnd > 0,
    );
    const provider = hasVietQr ? "vietqr" : "sandbox";
    const qrUrl = hasVietQr
      ? `https://img.vietqr.io/image/${encodeURIComponent(this.config.vietqrBankId!)}-${encodeURIComponent(this.config.vietqrAccountNo!)}-compact2.png?amount=${amountVnd}&addInfo=${encodeURIComponent(paymentCode)}${
          this.config.vietqrAccountName
            ? `&accountName=${encodeURIComponent(this.config.vietqrAccountName)}`
            : ""
        }`
      : null;

    const order = this.authRepo.createBillingOrder({
      id: crypto.randomUUID(),
      userId: user.id,
      planId,
      billingCycle,
      amountVnd,
      currency: "VND",
      provider,
      paymentCode,
      qrUrl,
    });

    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "billing.checkout_created",
      targetType: "billing_order",
      targetId: order.id,
      meta: { planId, billingCycle, amountVnd, provider, paymentCode },
      ip,
    });

    return { order, sandboxMode: provider === "sandbox" };
  }

  listBillingOrders(userId: string): ListBillingOrdersResponse {
    return { items: this.authRepo.listBillingOrdersByUser(userId) };
  }

  confirmBillingWebhook(
    payload: BillingWebhookPayload,
    providedSecret: string | undefined,
    ip: string | null,
  ): { ok: boolean; order: BillingOrderItem; alreadyPaid: boolean } {
    if (this.config.billingWebhookSecret) {
      if (
        !providedSecret ||
        !timingSafeStringEqual(this.config.billingWebhookSecret, providedSecret)
      ) {
        throw new ValidationError(
          401,
          "INVALID_WEBHOOK_SECRET",
          "Invalid billing webhook secret",
        );
      }
    } else if (!this.config.devReturnAuthTokens) {
      throw new ValidationError(
        403,
        "WEBHOOK_NOT_CONFIGURED",
        "Billing webhook secret is not configured",
      );
    }

    const result = this.authRepo.markBillingOrderPaidAndActivatePlan(
      payload.paymentCode,
      payload.providerRef ?? null,
    );
    if (!result) {
      throw new ValidationError(404, "ORDER_NOT_FOUND", "Billing order not found");
    }

    if (!result.alreadyPaid) {
      this.authRepo.appendAuditLog({
        actorUserId: result.order.userId,
        action: "billing.payment_confirmed",
        targetType: "billing_order",
        targetId: result.order.id,
        meta: {
          planId: result.order.planId,
          paymentCode: result.order.paymentCode,
          providerRef: payload.providerRef ?? null,
        },
        ip,
      });
    }

    return { ok: true, order: result.order, alreadyPaid: result.alreadyPaid };
  }

  listUsersAdmin(query: {
    limit: number;
    offset: number;
    search?: string;
    planId?: PlanId;
    status?: UserStatus;
  }): AdminUsersListResponse {
    return this.authRepo.listUsersAdmin({
      ...query,
      yearMonth: currentYearMonth(),
    });
  }

  updateUserAdmin(
    actorUser: AuthUser,
    targetUserId: string,
    patch: AdminUpdateUserRequest,
    ip: string | null,
  ): AuthUser {
    if (
      actorUser.id === targetUserId &&
      (patch.status === "suspended" || (patch.role !== undefined && patch.role !== "admin"))
    ) {
      throw new ValidationError(
        400,
        "CANNOT_MODIFY_SELF",
        "You cannot suspend yourself or remove your own admin role",
      );
    }

    const updated = this.authRepo.updateUserAdmin(targetUserId, patch);
    if (!updated) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }

    this.authRepo.appendAuditLog({
      actorUserId: actorUser.id,
      action: "admin.user_update",
      targetType: "user",
      targetId: targetUserId,
      meta: patch,
      ip,
    });
    return toPublicUser(updated);
  }

  listAuditLogsAdmin(query: {
    limit: number;
    offset: number;
    action?: string;
  }): AdminAuditLogsResponse {
    return this.authRepo.listAuditLogsAdmin(query);
  }

  getAdminStats(): AdminStatsResponse {
    return this.authRepo.getAdminStats(currentYearMonth());
  }

  recordAdminAudit(
    actor: AuthUser,
    action: string,
    targetType: string | null,
    targetId: string | null,
    ip: string | null,
    metadata?: unknown,
  ): void {
    this.authRepo.appendAuditLog({
      actorUserId: actor.id,
      action,
      targetType,
      targetId,
      meta: metadata,
      ip,
    });
  }

  revokeAllUserSessionsAdmin(
    actor: AuthUser,
    targetUserId: string,
    ip: string | null,
  ): { ok: true; revokedCount: number } {
    const target = this.authRepo.findUserById(targetUserId);
    if (!target) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    const revokedCount = this.authRepo.revokeOtherSessionsWithCount(targetUserId, null);
    this.recordAdminAudit(actor, "admin.user_revoke_sessions", "user", targetUserId, ip, {
      revokedCount,
    });
    return { ok: true, revokedCount };
  }

  unlockUserAccountAdmin(
    actor: AuthUser,
    targetUserId: string,
    ip: string | null,
  ): { ok: true } {
    const target = this.authRepo.findUserById(targetUserId);
    if (!target) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    this.authRepo.resetLoginFailures(targetUserId);
    this.recordAdminAudit(actor, "admin.user_unlock", "user", targetUserId, ip);
    return { ok: true };
  }

  resetUserMfaAdmin(
    actor: AuthUser,
    targetUserId: string,
    ip: string | null,
  ): { ok: true } {
    const target = this.authRepo.findUserById(targetUserId);
    if (!target) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    this.authRepo.disableUserMfa(targetUserId);
    this.recordAdminAudit(actor, "admin.user_reset_mfa", "user", targetUserId, ip);
    return { ok: true };
  }

  resetUserQuotaAdmin(
    actor: AuthUser,
    targetUserId: string,
    ip: string | null,
  ): { ok: true } {
    const target = this.authRepo.findUserById(targetUserId);
    if (!target) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    const yearMonth = currentYearMonth();
    this.authRepo.resetUserMonthlyUsage(targetUserId, yearMonth);
    this.recordAdminAudit(actor, "admin.user_reset_quota", "user", targetUserId, ip, {
      yearMonth,
    });
    return { ok: true };
  }

  sendPasswordResetAdmin(
    actor: AuthUser,
    targetUserId: string,
    ip: string | null,
  ): OkMessageResponse {
    const target = this.authRepo.findUserById(targetUserId);
    if (!target) {
      throw new ValidationError(404, "USER_NOT_FOUND", "User was not found");
    }
    const res = this.requestPasswordReset(target.email, ip);
    this.recordAdminAudit(actor, "admin.user_password_reset_sent", "user", targetUserId, ip, {
      email: target.email,
    });
    return res;
  }

  listBillingOrdersAdmin(query: {
    limit: number;
    offset: number;
    status?: string;
    search?: string;
  }): AdminBillingOrdersListResponse {
    return this.authRepo.listBillingOrdersAdmin(query);
  }

  approveBillingOrderAdmin(
    actor: AuthUser,
    orderId: string,
    ip: string | null,
  ): { ok: true; order: BillingOrderItem; alreadyPaid: boolean } {
    const existing = this.authRepo.findBillingOrderById(orderId);
    if (!existing) {
      throw new ValidationError(404, "ORDER_NOT_FOUND", "Billing order not found");
    }
    const result = this.authRepo.markBillingOrderPaidAndActivatePlan(
      existing.paymentCode,
      "admin_manual",
    );
    if (!result) {
      throw new ValidationError(404, "ORDER_NOT_FOUND", "Billing order not found");
    }
    if (!result.alreadyPaid) {
      this.recordAdminAudit(actor, "admin.billing_order_approve", "billing_order", orderId, ip, {
        userId: result.order.userId,
        planId: result.order.planId,
        paymentCode: result.order.paymentCode,
        amountVnd: result.order.amountVnd,
      });
    }
    return { ok: true, order: result.order, alreadyPaid: result.alreadyPaid };
  }

  failBillingOrderAdmin(
    actor: AuthUser,
    orderId: string,
    ip: string | null,
  ): { ok: true } {
    const existing = this.authRepo.findBillingOrderById(orderId);
    if (!existing) {
      throw new ValidationError(404, "ORDER_NOT_FOUND", "Billing order not found");
    }
    const updated = this.authRepo.updateBillingOrderStatus(orderId, "failed");
    if (!updated) {
      throw new ValidationError(
        409,
        "ORDER_NOT_PENDING",
        "Only pending billing orders can be marked as failed",
      );
    }
    this.recordAdminAudit(actor, "admin.billing_order_fail", "billing_order", orderId, ip, {
      userId: existing.userId,
      planId: existing.planId,
      paymentCode: existing.paymentCode,
    });
    return { ok: true };
  }

  listAllApiKeysAdmin(query: { limit: number; offset: number }): AdminApiKeysListResponse {
    return this.authRepo.listAllApiKeysAdmin(query.limit, query.offset);
  }

  revokeApiKeyAdmin(actor: AuthUser, keyId: string, ip: string | null): { ok: true } {
    const revoked = this.authRepo.revokeApiKeyByIdAdmin(keyId);
    if (!revoked) {
      throw new ValidationError(404, "API_KEY_NOT_FOUND", "API key not found or already revoked");
    }
    this.recordAdminAudit(actor, "admin.api_key_revoke", "api_key", keyId, ip);
    return { ok: true };
  }

  listAllSharesAdmin(query: { limit: number; offset: number }): AdminSharesListResponse {
    return this.authRepo.listAllSharesAdmin(query.limit, query.offset);
  }

  revokeShareAdmin(actor: AuthUser, shareId: string, ip: string | null): { ok: true } {
    const revoked = this.authRepo.revokeShareByIdAdmin(shareId);
    if (!revoked) {
      throw new ValidationError(404, "SHARE_NOT_FOUND", "Share not found or already revoked");
    }
    this.recordAdminAudit(actor, "admin.share_revoke", "route_share", shareId, ip);
    return { ok: true };
  }

  requestPasswordReset(email: string, ip: string | null): OkMessageResponse {
    const normalizedEmail = email.trim().toLowerCase();
    const user = this.authRepo.findUserByEmail(normalizedEmail);
    let devToken: string | undefined;

    if (user && user.status === "active") {
      const rawToken = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();
      this.authRepo.createAuthToken({
        tokenHash: sha256Hex(rawToken),
        userId: user.id,
        purpose: "password_reset",
        expiresAt,
      });
      this.authRepo.appendAuditLog({
        actorUserId: user.id,
        action: "auth.password_reset_request",
        targetType: "user",
        targetId: user.id,
        ip,
      });
      const resetBaseUrl = this.config.webBaseUrl || "http://localhost:3000";
      const resetUrl = `${resetBaseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
      this.dispatchMail({
        to: user.email,
        subject: "Reset your TSPTW Studio password",
        text: `Use the following link to reset your password (valid for 30 minutes):\n${resetUrl}`,
        html: `<p>Use the following link to reset your password (valid for 30 minutes):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
      });
      devToken = rawToken;
    }

    return {
      ok: true,
      message: "If an account exists for that email, a password reset link has been generated.",
      ...(this.config.devReturnAuthTokens && devToken ? { devToken } : {}),
    };
  }

  async resetPassword(
    token: string,
    newPassword: string,
    ip: string | null,
  ): Promise<OkMessageResponse> {
    const consumed = this.authRepo.consumeAuthToken(sha256Hex(token), "password_reset");
    if (!consumed) {
      throw new ValidationError(
        400,
        "INVALID_OR_EXPIRED_TOKEN",
        "Reset token is invalid or has expired.",
      );
    }

    const nextHash = await hashPassword(newPassword);
    this.authRepo.updateUserPassword(consumed.userId, nextHash);
    this.authRepo.revokeOtherSessions(consumed.userId, null);
    this.authRepo.appendAuditLog({
      actorUserId: consumed.userId,
      action: "auth.password_reset_complete",
      targetType: "user",
      targetId: consumed.userId,
      ip,
    });
    return {
      ok: true,
      message: "Password has been reset successfully.",
    };
  }

  requestEmailVerification(user: AuthUser, ip: string | null): OkMessageResponse {
    const fresh = this.authRepo.findUserById(user.id);
    if (fresh?.emailVerifiedAt || user.emailVerifiedAt) {
      return {
        ok: true,
        message: "Email is already verified.",
      };
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + EMAIL_VERIFY_TTL_MS).toISOString();
    this.authRepo.createAuthToken({
      tokenHash: sha256Hex(rawToken),
      userId: user.id,
      purpose: "email_verify",
      expiresAt,
    });
    this.authRepo.appendAuditLog({
      actorUserId: user.id,
      action: "auth.email_verify_request",
      targetType: "user",
      targetId: user.id,
      ip,
    });
    const verifyBaseUrl = this.config.webBaseUrl || "http://localhost:3000";
    const verifyUrl = `${verifyBaseUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;
    this.dispatchMail({
      to: fresh?.email ?? user.email,
      subject: "Verify your TSPTW Studio email",
      text: `Confirm your email address using this link (valid for 24 hours):\n${verifyUrl}`,
      html: `<p>Confirm your email address using this link (valid for 24 hours):</p><p><a href="${verifyUrl}">${verifyUrl}</a></p>`,
    });
    return {
      ok: true,
      message: "A verification token has been generated.",
      ...(this.config.devReturnAuthTokens ? { devToken: rawToken } : {}),
    };
  }

  confirmEmailVerification(token: string, ip: string | null): OkMessageResponse {
    const consumed = this.authRepo.consumeAuthToken(sha256Hex(token), "email_verify");
    if (!consumed) {
      throw new ValidationError(
        400,
        "INVALID_OR_EXPIRED_TOKEN",
        "Verification token is invalid or has expired.",
      );
    }

    this.authRepo.markEmailVerified(consumed.userId);
    this.authRepo.appendAuditLog({
      actorUserId: consumed.userId,
      action: "auth.email_verified",
      targetType: "user",
      targetId: consumed.userId,
      ip,
    });
    return {
      ok: true,
      message: "Email verified successfully.",
    };
  }
}
