import { createHmac, randomBytes, timingSafeEqual } from "crypto";

// Ephemeral CSPRNG fallback prevents forged tokens if SESSION_SECRET is unset
const EPHEMERAL_SECRET = randomBytes(32).toString("hex");

function getSigningSecret(): string {
  return process.env.SESSION_SECRET || EPHEMERAL_SECRET;
}

export function getSessionSecret(): string {
  return getSigningSecret();
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

function sign(data: string): string {
  return createHmac("sha256", getSigningSecret()).update(data).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export interface TokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function createAuthToken(userId: string, ttlMs = SEVEN_DAYS_MS): string {
  const now = Date.now();
  const payload: TokenPayload = {
    sub: userId,
    iat: now,
    exp: now + ttlMs,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = sign(encoded);
  return `${encoded}.${signature}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = sign(encoded);
  if (!safeEqual(providedSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as TokenPayload;
    if (
      !parsed ||
      typeof parsed.sub !== "string" ||
      !parsed.sub ||
      typeof parsed.exp !== "number" ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export type OAuthPlatform = "web" | "android";

interface OAuthStatePayload {
  n: string; // nonce
  p: OAuthPlatform;
  t: number; // issued-at timestamp
}

const TEN_MINUTES_MS = 10 * 60 * 1000;

export function createOAuthState(platform: OAuthPlatform): string {
  const payload: OAuthStatePayload = {
    n: randomBytes(16).toString("hex"),
    p: platform,
    t: Date.now(),
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  return `${encoded}.${sign(`state:${encoded}`)}`;
}

export function verifyOAuthState(state: unknown): OAuthStatePayload | null {
  if (typeof state !== "string") return null;
  const parts = state.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = sign(`state:${encoded}`);
  if (!safeEqual(providedSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as OAuthStatePayload;
    if (
      !parsed ||
      typeof parsed.n !== "string" ||
      (parsed.p !== "web" && parsed.p !== "android") ||
      typeof parsed.t !== "number" ||
      Date.now() - parsed.t > TEN_MINUTES_MS ||
      parsed.t > Date.now() + 60_000
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// One-time exchange codes prevent leaking bearer tokens in Android intent URLs/history
interface ExchangeEntry {
  userId: string;
  expiresAt: number;
}

const exchangeCodes = new Map<string, ExchangeEntry>();
const EXCHANGE_TTL_MS = 2 * 60 * 1000;
const MAX_PENDING_CODES = 500;

function pruneExpiredCodes() {
  const now = Date.now();
  for (const [code, entry] of exchangeCodes.entries()) {
    if (entry.expiresAt <= now) {
      exchangeCodes.delete(code);
    }
  }
}

export function createExchangeCode(userId: string): string {
  pruneExpiredCodes();
  if (exchangeCodes.size >= MAX_PENDING_CODES) {
    const oldestKey = exchangeCodes.keys().next().value;
    if (oldestKey) exchangeCodes.delete(oldestKey);
  }
  const code = randomBytes(32).toString("base64url");
  exchangeCodes.set(code, {
    userId,
    expiresAt: Date.now() + EXCHANGE_TTL_MS,
  });
  return code;
}

export function consumeExchangeCode(code: unknown): string | null {
  if (typeof code !== "string" || code.length < 16 || code.length > 128) {
    return null;
  }
  pruneExpiredCodes();
  const entry = exchangeCodes.get(code);
  if (!entry) return null;
  exchangeCodes.delete(code); // Single-use only
  if (entry.expiresAt <= Date.now()) return null;
  return entry.userId;
}
