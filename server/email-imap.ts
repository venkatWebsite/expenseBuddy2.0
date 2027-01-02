import dns from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";
import type { Duplex } from "node:stream";
import {
  extractPlainText,
  isVerifiedPaymentEmailHeader,
  normalizeImapPassword,
  parseHeaders,
} from "../shared/email-mime";
import { parseEmailAlertText, type ParsedUpiEvent } from "../client/src/lib/upi-parser";

export const IMAP_TLS_PORT = 993;
const CONNECT_TIMEOUT_MS = 10_000;
const COMMAND_TIMEOUT_MS = 15_000;
const MAX_SEARCH_IDS = 250;
const MAX_BODY_FETCHES = 80;
const HEADER_BATCH_SIZE = 40;
const MAX_BODY_BYTES = 32_768;
const ONE_DAY_MS = 86_400_000;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return true;
  }
  const [o0, o1, o2] = parts;
  if (o0 === 0 || o0 === 10 || o0 === 127) return true;
  if (o0 === 100 && o1 >= 64 && o1 <= 127) return true;
  if (o0 === 169 && o1 === 254) return true;
  if (o0 === 172 && o1 >= 16 && o1 <= 31) return true;
  if (o0 === 192 && o1 === 168) return true;
  if (o0 === 192 && o1 === 0 && o2 === 2) return true;
  if (o0 >= 224) return true; // multicast / reserved
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("ff")) {
      return true;
    }
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(lower);
    if (mapped) return isBlockedIpv4(mapped[1]);
    return false;
  }
  return true;
}

export async function validateImapTarget(host: string, port: number): Promise<string> {
  if (port !== IMAP_TLS_PORT) {
    throw new Error("Only secure IMAP over TLS (port 993) is permitted.");
  }
  const cleanHost = (host || "").trim().toLowerCase();
  if (
    !cleanHost ||
    !/^[a-z0-9.-]+$/.test(cleanHost) ||
    cleanHost === "localhost" ||
    cleanHost.endsWith(".local")
  ) {
    throw new Error("Invalid or disallowed IMAP server host.");
  }
  if (net.isIP(cleanHost) && isBlockedIpAddress(cleanHost)) {
    throw new Error("Connection to private or local addresses is blocked.");
  }
  const records = await dns.lookup(cleanHost, { all: true });
  if (!records || records.length === 0) {
    throw new Error("Could not resolve IMAP server host.");
  }
  for (const r of records) {
    if (isBlockedIpAddress(r.address)) {
      throw new Error("Connection to private or local addresses is blocked.");
    }
  }
  return cleanHost;
}

function formatImapDate(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

interface ImapChunk {
  line: string;
  literals: Buffer[];
}

class ImapStreamSession {
  private buf: Buffer = Buffer.alloc(0);
  private closed = false;
  private waiter: (() => void) | null = null;
  private error: Error | null = null;
  private tagSeq = 0;

  constructor(private readonly stream: Duplex) {
    stream.on("data", (chunk: Buffer | string) => {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "latin1");
      this.buf = Buffer.concat([this.buf, b]);
      this.wake();
    });
    stream.on("error", (err) => {
      this.error = err instanceof Error ? err : new Error(String(err));
      this.closed = true;
      this.wake();
    });
    stream.on("end", () => {
      this.closed = true;
      this.wake();
    });
    stream.on("close", () => {
      this.closed = true;
      this.wake();
    });
  }

  private wake() {
    if (this.waiter) {
      const fn = this.waiter;
      this.waiter = null;
      fn();
    }
  }

  private async waitForData(): Promise<void> {
    if (this.closed) {
      if (this.error) throw this.error;
      throw new Error("IMAP connection closed unexpectedly.");
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.waiter === onWake) this.waiter = null;
        reject(new Error("IMAP connection timed out."));
      }, COMMAND_TIMEOUT_MS);
      const onWake = () => {
        clearTimeout(timer);
        resolve();
      };
      this.waiter = onWake;
    });
  }

  private async readLine(): Promise<string> {
    while (true) {
      const lf = this.buf.indexOf(0x0a);
      if (lf >= 0) {
        const end = lf > 0 && this.buf[lf - 1] === 0x0d ? lf - 1 : lf;
        const line = this.buf.subarray(0, end).toString("latin1");
        this.buf = this.buf.subarray(lf + 1);
        return line;
      }
      await this.waitForData();
    }
  }

  private async readExact(count: number): Promise<Buffer> {
    while (this.buf.length < count) {
      await this.waitForData();
    }
    const out = this.buf.subarray(0, count);
    this.buf = this.buf.subarray(count);
    return out;
  }

  private writeRaw(data: string | Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
      this.stream.write(data, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  private nextTag(): string {
    this.tagSeq += 1;
    return `A${String(this.tagSeq).padStart(3, "0")}`;
  }

  private isQuotedSafe(s: string): boolean {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 32 || c > 126 || c === 34 || c === 92) return false;
    }
    return true;
  }

  private async sendAtomOrLiteral(value: string): Promise<void> {
    if (this.isQuotedSafe(value)) {
      await this.writeRaw(`"${value}"`);
      return;
    }
    const bytes = Buffer.from(value, "utf8");
    await this.writeRaw(`{${bytes.length}}\r\n`);
    const cont = await this.readLine();
    if (!cont.startsWith("+")) {
      throw new Error(`IMAP server rejected login input: ${cont}`);
    }
    await this.writeRaw(bytes);
  }

  private async readUntilTag(tag: string, captureLiterals: boolean): Promise<ImapChunk[]> {
    const untagged: ImapChunk[] = [];
    while (true) {
      const line = await this.readLine();
      if (line.startsWith(`${tag} `)) {
        if (!line.startsWith(`${tag} OK`)) {
          throw new Error(line.slice(tag.length).trim());
        }
        return untagged;
      }
      const literals: Buffer[] = [];
      let combined = line;
      let current = line;
      while (true) {
        const lm = /\{(\d+)\}\s*$/.exec(current);
        if (!lm) break;
        const size = Number.parseInt(lm[1], 10);
        const lit = await this.readExact(size);
        if (captureLiterals) literals.push(lit);
        current = await this.readLine();
        combined += ` ${current}`;
      }
      untagged.push({ line: combined, literals });
    }
  }

  async readGreeting(): Promise<void> {
    const greeting = await this.readLine();
    if (!greeting.startsWith("* OK") && !greeting.startsWith("* PREAUTH")) {
      throw new Error(`Unexpected IMAP greeting: ${greeting}`);
    }
  }

  async login(email: string, password: string): Promise<void> {
    if (!email.trim() || !password) {
      throw new Error("Email and App Password are required.");
    }
    const tag = this.nextTag();
    await this.writeRaw(`${tag} LOGIN `);
    await this.sendAtomOrLiteral(email.trim());
    await this.writeRaw(" ");
    await this.sendAtomOrLiteral(password);
    await this.writeRaw("\r\n");
    await this.readUntilTag(tag, false);
  }

  async examineInbox(): Promise<number> {
    const tag = this.nextTag();
    await this.writeRaw(`${tag} EXAMINE "INBOX"\r\n`);
    const lines = await this.readUntilTag(tag, false);
    let total = 0;
    for (const chunk of lines) {
      const em = /\*\s+(\d+)\s+EXISTS/i.exec(chunk.line);
      if (em) total = Number.parseInt(em[1], 10);
    }
    return total;
  }

  async searchRange(sinceDate: string, beforeDate: string): Promise<number[]> {
    const tag = this.nextTag();
    await this.writeRaw(`${tag} SEARCH SINCE ${sinceDate} BEFORE ${beforeDate}\r\n`);
    const lines = await this.readUntilTag(tag, false);
    const ids: number[] = [];
    for (const chunk of lines) {
      if (chunk.line.startsWith("* SEARCH")) {
        const rest = chunk.line.slice(8).trim();
        if (!rest) continue;
        for (const p of rest.split(/\s+/)) {
          const id = Number.parseInt(p, 10);
          if (Number.isFinite(id) && id > 0) ids.push(id);
        }
      }
    }
    return ids;
  }

  async fetchBatch(seqSet: string, itemsExpr: string): Promise<ImapChunk[]> {
    const tag = this.nextTag();
    await this.writeRaw(`${tag} FETCH ${seqSet} ${itemsExpr}\r\n`);
    return this.readUntilTag(tag, true);
  }

  async safeLogout(): Promise<void> {
    try {
      if (!this.closed) {
        const tag = this.nextTag();
        await this.writeRaw(`${tag} LOGOUT\r\n`);
        await this.readUntilTag(tag, false);
      }
    } catch {
      // ignore logout errors on close
    }
  }
}

export async function runImapVerifyOverStream(
  stream: Duplex,
  email: string,
  password: string,
): Promise<{ ok: boolean; totalMessages: number; error?: string }> {
  const session = new ImapStreamSession(stream);
  try {
    await session.readGreeting();
    await session.login(email, password);
    const totalMessages = await session.examineInbox();
    return { ok: true, totalMessages };
  } catch (err) {
    return {
      ok: false,
      totalMessages: 0,
      error: friendlyError(err),
    };
  } finally {
    await session.safeLogout();
  }
}

export async function runImapFetchOverStream(
  stream: Duplex,
  email: string,
  password: string,
  fromStartMs: number,
  toEndMs: number,
): Promise<{ scannedInRange: number; matchedAlerts: number; items: ParsedUpiEvent[] }> {
  const session = new ImapStreamSession(stream);
  try {
    await session.readGreeting();
    await session.login(email, password);
    await session.examineInbox();

    const sinceStr = formatImapDate(fromStartMs - ONE_DAY_MS);
    const beforeStr = formatImapDate(toEndMs + 2 * ONE_DAY_MS);
    const allIds = await session.searchRange(sinceStr, beforeStr);
    if (allIds.length === 0) {
      return { scannedInRange: 0, matchedAlerts: 0, items: [] };
    }

    const recentIds = allIds.slice(Math.max(0, allIds.length - MAX_SEARCH_IDS));
    const matched: Array<{ seqId: number; from: string; subject: string; timestampMs: number }> = [];
    let scannedInRange = 0;

    for (let i = 0; i < recentIds.length; i += HEADER_BATCH_SIZE) {
      const batch = recentIds.slice(i, i + HEADER_BATCH_SIZE);
      const chunks = await session.fetchBatch(
        batch.join(","),
        "(INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])",
      );
      for (const chunk of chunks) {
        const sm = /^\*\s+(\d+)\s+FETCH\b/i.exec(chunk.line);
        if (!sm) continue;
        const seqId = Number.parseInt(sm[1], 10);
        const im = /INTERNALDATE\s+"([^"]+)"/i.exec(chunk.line);
        const rawHdr = chunk.literals[0]?.toString("latin1") || "";
        const hdrs = parseHeaders(rawHdr, im?.[1]);
        if (hdrs.timestampMs > 0 && (hdrs.timestampMs < fromStartMs || hdrs.timestampMs > toEndMs)) {
          continue;
        }
        scannedInRange += 1;
        if (isVerifiedPaymentEmailHeader(hdrs.from, hdrs.subject)) {
          matched.push({
            seqId,
            from: hdrs.from,
            subject: hdrs.subject,
            timestampMs: hdrs.timestampMs,
          });
        }
      }
    }

    if (matched.length === 0) {
      return { scannedInRange, matchedAlerts: 0, items: [] };
    }

    const toFetch = matched.slice(Math.max(0, matched.length - MAX_BODY_FETCHES));
    const items: ParsedUpiEvent[] = [];

    for (const cand of toFetch) {
      const bodyChunks = await session.fetchBatch(
        String(cand.seqId),
        `(BODY.PEEK[]<0.${MAX_BODY_BYTES}>)`,
      );
      const rawBuf = bodyChunks[0]?.literals[0];
      if (!rawBuf) continue;
      const plain = extractPlainText(rawBuf.toString("latin1"));
      const parsed = parseEmailAlertText({
        from: cand.from,
        subject: cand.subject,
        body: plain,
        timestamp: cand.timestampMs > 0 ? cand.timestampMs : Date.now(),
      });
      if (parsed) items.push(parsed);
    }

    return { scannedInRange, matchedAlerts: matched.length, items };
  } finally {
    await session.safeLogout();
  }
}

async function openTlsConnection(host: string, port: number): Promise<tls.TLSSocket> {
  const cleanHost = await validateImapTarget(host, port);
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: cleanHost,
      port,
      servername: cleanHost,
      rejectUnauthorized: true,
    });
    const timer = setTimeout(() => {
      socket.destroy(new Error("Connection timed out — verify IMAP host and internet access."));
    }, CONNECT_TIMEOUT_MS);
    socket.once("secureConnect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || "");
  if (!msg) return "Could not connect to IMAP server.";
  const lower = msg.toLowerCase();
  if (
    lower.includes("authenticationfailed") ||
    lower.includes("invalid credentials") ||
    lower.includes("login failed")
  ) {
    return "Login rejected — please use a valid App Password (not your normal login password).";
  }
  if (lower.includes("timed out") || lower.includes("timeout")) {
    return "Connection timed out — verify IMAP host and internet access.";
  }
  if (lower.includes("enotfound") || lower.includes("eai_again")) {
    return "Could not find IMAP server host.";
  }
  return msg;
}

export async function verifyImapAccount(options: {
  host: string;
  port: number;
  email: string;
  password: string;
}) {
  const cleanPass = normalizeImapPassword(options.password, options.host);
  let socket: tls.TLSSocket | null = null;
  try {
    socket = await openTlsConnection(options.host, options.port);
    return await runImapVerifyOverStream(socket, options.email, cleanPass);
  } catch (err) {
    return { ok: false, totalMessages: 0, error: friendlyError(err) };
  } finally {
    socket?.destroy();
  }
}

export async function fetchImapTransactions(options: {
  host: string;
  port: number;
  email: string;
  password: string;
  fromStartMs: number;
  toEndMs: number;
}) {
  const cleanPass = normalizeImapPassword(options.password, options.host);
  let socket: tls.TLSSocket | null = null;
  try {
    socket = await openTlsConnection(options.host, options.port);
    return await runImapFetchOverStream(
      socket,
      options.email,
      cleanPass,
      options.fromStartMs,
      options.toEndMs,
    );
  } finally {
    socket?.destroy();
  }
}
