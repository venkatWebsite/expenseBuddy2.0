export type EmailProviderId =
  | "gmail"
  | "yahoo"
  | "zoho_in"
  | "zoho_com"
  | "icloud"
  | "fastmail"
  | "aol"
  | "outlook"
  | "custom";

export interface EmailProviderPreset {
  id: EmailProviderId;
  label: string;
  host: string;
  port: number;
  requiresOAuthNotice?: boolean;
  appPasswordHint: string;
}

export const EMAIL_PROVIDERS: EmailProviderPreset[] = [
  {
    id: "gmail",
    label: "Gmail",
    host: "imap.gmail.com",
    port: 993,
    appPasswordHint:
      "Turn on 2-Step Verification in Google Account → Security, open myaccount.google.com/apppasswords, create an App Password for Expense Buddy, and paste the 16-letter code.",
  },
  {
    id: "yahoo",
    label: "Yahoo",
    host: "imap.mail.yahoo.com",
    port: 993,
    appPasswordHint:
      "Open Yahoo Account Security → Generate app password → select Other App, name it Expense Buddy, and paste the generated password.",
  },
  {
    id: "zoho_in",
    label: "Zoho",
    host: "imap.zoho.in",
    port: 993,
    appPasswordHint:
      "Open Zoho Accounts → Security → App Passwords, enable IMAP access in Zoho Mail Settings, and paste the app-specific password. (Use imap.zoho.com for global accounts.)",
  },
  {
    id: "zoho_com",
    label: "Zoho (.com)",
    host: "imap.zoho.com",
    port: 993,
    appPasswordHint:
      "Open Zoho Accounts → Security → App Passwords, enable IMAP access in Zoho Mail Settings, and paste the app-specific password.",
  },
  {
    id: "icloud",
    label: "iCloud",
    host: "imap.mail.me.com",
    port: 993,
    appPasswordHint:
      "Sign in at account.apple.com → Sign-In and Security → App-Specific Passwords → generate one for Expense Buddy.",
  },
  {
    id: "fastmail",
    label: "Fastmail",
    host: "imap.fastmail.com",
    port: 993,
    appPasswordHint:
      "Open Fastmail Settings → Privacy & Security → Manage App Passwords → create a read-only IMAP password.",
  },
  {
    id: "aol",
    label: "AOL",
    host: "imap.aol.com",
    port: 993,
    appPasswordHint:
      "Open AOL Account Security → Generate app password → paste the generated password here.",
  },
  {
    id: "outlook",
    label: "Outlook",
    host: "outlook.office365.com",
    port: 993,
    requiresOAuthNotice: true,
    appPasswordHint:
      "Microsoft disabled IMAP App Passwords for personal @outlook.com / @hotmail.com / @live.com accounts (OAuth2 only). Forward bank alert emails to Gmail/Zoho/Yahoo, or use Android Email App Push notifications in Live Push Alerts below.",
  },
  {
    id: "custom",
    label: "Custom IMAP",
    host: "",
    port: 993,
    appPasswordHint:
      "Enter your provider's TLS IMAP server (port 993) and your IMAP / App Password.",
  },
];

export const EMAIL_PROVIDER_BY_ID: Record<EmailProviderId, EmailProviderPreset> =
  EMAIL_PROVIDERS.reduce(
    (acc, p) => {
      acc[p.id] = p;
      return acc;
    },
    {} as Record<EmailProviderId, EmailProviderPreset>,
  );

export function detectEmailProvider(email: string): EmailProviderPreset {
  const trimmed = (email || "").trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at === -1 || at === trimmed.length - 1) {
    return EMAIL_PROVIDER_BY_ID.custom;
  }
  const domain = trimmed.slice(at + 1);

  if (domain === "gmail.com" || domain === "googlemail.com") {
    return EMAIL_PROVIDER_BY_ID.gmail;
  }
  if (
    domain === "yahoo.com" ||
    domain === "yahoo.co.in" ||
    domain === "yahoo.in" ||
    domain === "ymail.com"
  ) {
    return EMAIL_PROVIDER_BY_ID.yahoo;
  }
  if (domain === "zohomail.in" || domain === "zoho.in") {
    return EMAIL_PROVIDER_BY_ID.zoho_in;
  }
  if (domain === "zohomail.com" || domain === "zoho.com") {
    return EMAIL_PROVIDER_BY_ID.zoho_com;
  }
  if (domain === "icloud.com" || domain === "me.com" || domain === "mac.com") {
    return EMAIL_PROVIDER_BY_ID.icloud;
  }
  if (domain === "fastmail.com" || domain === "fastmail.fm") {
    return EMAIL_PROVIDER_BY_ID.fastmail;
  }
  if (domain === "aol.com") {
    return EMAIL_PROVIDER_BY_ID.aol;
  }
  if (
    domain === "outlook.com" ||
    domain === "outlook.in" ||
    domain === "hotmail.com" ||
    domain === "hotmail.co.in" ||
    domain === "live.com" ||
    domain === "live.in" ||
    domain === "msn.com"
  ) {
    return EMAIL_PROVIDER_BY_ID.outlook;
  }
  return {
    ...EMAIL_PROVIDER_BY_ID.custom,
    host: `imap.${domain}`,
  };
}

export function normalizeImapPassword(rawPassword: string, host: string): string {
  const cleanHost = (host || "").trim().toLowerCase();
  if (cleanHost === "imap.gmail.com" || cleanHost === "imap.googlemail.com") {
    return (rawPassword || "").replace(/\s+/g, "");
  }
  return (rawPassword || "").trim();
}

export interface ParsedEmailHeaders {
  from: string;
  subject: string;
  dateHeader: string;
  contentType: string;
  transferEncoding: string;
  timestampMs: number;
}

const CONSUMER_WEBMAIL_DOMAINS = [
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "yahoo.in",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "zohomail.in",
  "zohomail.com",
  "zoho.com",
  "zoho.in",
  "rediffmail.com",
  "gmx.com",
  "mail.com",
];

const EMAIL_DOMAIN_REGEX = /[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+)/;
const BANK_SENDER_DOMAIN_REGEX =
  /(?:\.bank\.in$|hdfcbank|icicibank|sbi\.co\.in|sbi\.bank\.in|statebank|sbicard|axisbank|kotak|idfcfirstbank|idfcfirst|idfcbank|indusind|canarabank|bankofbaroda|bobfinancial|pnb\.co\.in|pnbindia|federalbank|yesbank|aubank|rblbank|unionbankofindia|indianbank|bankofindia|mahabank|bankofmaharashtra|jiopaymentsbank|equitasbank|ujjivan|dcbbank|tmbnet|csb\.co\.in|jkbank|psbindia|centralbank|ucobank|iob\.in|southindianbank|kvbmail|ktkbank|cityunionbank|bandhanbank|\bsc\.com$|hsbc|dbs\.com|airtelbank|paytmbank|ippbonline|getonecard|aexp\.com|americanexpress)/i;
const UPI_APP_DOMAIN_REGEX =
  /(?:googlepay|phonepe\.com|phonepe\.in|paytm\.com|paytm\.in|amazonpay\.in|cred\.club|bharatpe\.com|npci\.org\.in|jupiter\.money|epifi\.com|sliceit\.com|mobikwik\.com|navi\.com)/i;
const GOOGLE_PAYMENT_SENDER_REGEX =
  /(?:payments-noreply@google\.com|noreply-googlepay@google\.com|googlepay-noreply@google\.com)/i;
const GOOGLE_PAY_CONTEXT_REGEX = /(?:google\s*pay|\bgpay\b|upi)/i;
const AMAZON_PAY_CONTEXT_REGEX = /(?:amazon\s*pay|\bupi\b|paid|debited|refund|credited)/i;

const B64_ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_MAP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_ALPHA.length; i++) {
  B64_MAP[B64_ALPHA.charCodeAt(i)] = i;
}

export function decodeBase64Bytes(input: string): Uint8Array {
  if (!input) return new Uint8Array(0);
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    if (ch === 61 /* = */) break;
    if (ch >= 128) continue;
    const val = B64_MAP[ch];
    if (val < 0) continue;
    buf = (buf << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

function decodeBytesWithCharset(bytes: Uint8Array, charsetName?: string): string {
  const cs = (charsetName || "utf-8").trim().toLowerCase();
  const normalized =
    cs === "utf8" || cs === "utf-8" || cs === "us-ascii" || cs === "ascii"
      ? "utf-8"
      : cs;
  try {
    return new TextDecoder(normalized, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
}

export function decodeQuotedPrintable(input: string, charsetName?: string): string {
  if (!input) return "";
  const cleaned = input.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === "=" && i + 2 < cleaned.length) {
      const hex = cleaned.slice(i + 1, i + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(cleaned.charCodeAt(i) & 0xff);
  }
  return decodeBytesWithCharset(Uint8Array.from(bytes), charsetName);
}

export function decodeHeaderValue(raw?: string | null): string {
  if (!raw) return "";
  let unfolded = raw.replace(/\r?\n[ \t]+/g, " ").trim();
  unfolded = unfolded.replace(/(\?=)[ \t\r\n]+(=\?)/g, "$1$2");

  const encRegex = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;
  let result = "";
  let pendingBytes: number[] = [];
  let pendingCharset: string | null = null;
  let lastIndex = 0;
  let m: RegExpExecArray | null;

  const flush = () => {
    if (pendingBytes.length === 0) return;
    result += decodeBytesWithCharset(Uint8Array.from(pendingBytes), pendingCharset || "utf-8");
    pendingBytes = [];
  };

  while ((m = encRegex.exec(unfolded)) !== null) {
    const between = unfolded.slice(lastIndex, m.index);
    if (between) {
      flush();
      pendingCharset = null;
      result += between;
    }
    const cs = m[1].toLowerCase();
    const enc = m[2].toUpperCase();
    const payload = m[3];
    let chunk: Uint8Array;
    if (enc === "B") {
      chunk = decodeBase64Bytes(payload);
    } else {
      const q = payload.replace(/_/g, " ");
      const arr: number[] = [];
      for (let i = 0; i < q.length; i++) {
        if (q[i] === "=" && i + 2 < q.length && /^[0-9a-fA-F]{2}$/.test(q.slice(i + 1, i + 3))) {
          arr.push(Number.parseInt(q.slice(i + 1, i + 3), 16));
          i += 2;
        } else {
          arr.push(q.charCodeAt(i) & 0xff);
        }
      }
      chunk = Uint8Array.from(arr);
    }
    if (pendingCharset && pendingCharset !== cs) {
      flush();
    }
    pendingCharset = cs;
    for (let i = 0; i < chunk.length; i++) pendingBytes.push(chunk[i]);
    lastIndex = encRegex.lastIndex;
  }

  flush();
  if (lastIndex < unfolded.length) {
    result += unfolded.slice(lastIndex);
  }
  return result.replace(/\s+/g, " ").trim();
}

export function parseHeaderMap(rawHeaders: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!rawHeaders) return map;
  const unfolded = rawHeaders.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (!(key in map)) {
      map[key] = val;
    }
  }
  return map;
}

export function parseEmailTimestamp(dateHeader?: string, internalDate?: string): number {
  if (internalDate && internalDate.trim()) {
    const norm = internalDate.trim().replace(/-/g, " ");
    const parsed = Date.parse(norm);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (dateHeader && dateHeader.trim()) {
    let cleaned = dateHeader.trim().replace(/\s*\([^)]*\)\s*$/, "");
    cleaned = cleaned.replace(/\s+IST$/i, " +0530").replace(/\s+(?:UTC|GMT)$/i, " +0000");
    const parsed = Date.parse(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function parseHeaders(rawHeaders: string, internalDate?: string): ParsedEmailHeaders {
  const map = parseHeaderMap(rawHeaders);
  return {
    from: decodeHeaderValue(map.from),
    subject: decodeHeaderValue(map.subject),
    dateHeader: (map.date || "").trim(),
    contentType: (map["content-type"] || "").trim(),
    transferEncoding: (map["content-transfer-encoding"] || "").trim().toLowerCase(),
    timestampMs: parseEmailTimestamp(map.date, internalDate),
  };
}

export function isVerifiedPaymentEmailHeader(from: string, subject: string): boolean {
  const safeFrom = (from || "").trim();
  const safeSubject = (subject || "").trim();
  if (!safeFrom) return false;

  const m = EMAIL_DOMAIN_REGEX.exec(safeFrom);
  if (!m || !m[1]) return false;
  const domain = m[1].toLowerCase();

  for (const consumer of CONSUMER_WEBMAIL_DOMAINS) {
    if (domain === consumer || domain.endsWith(`.${consumer}`)) {
      return false;
    }
  }

  if (BANK_SENDER_DOMAIN_REGEX.test(domain)) return true;
  if (UPI_APP_DOMAIN_REGEX.test(domain)) return true;

  const lowerFrom = safeFrom.toLowerCase();
  const combined = `${safeFrom} ${safeSubject}`.toLowerCase();
  if (GOOGLE_PAYMENT_SENDER_REGEX.test(lowerFrom)) return true;
  if (
    (domain === "google.com" || domain.endsWith(".google.com")) &&
    GOOGLE_PAY_CONTEXT_REGEX.test(combined)
  ) {
    return true;
  }
  if (
    (domain === "amazon.in" || domain.endsWith(".amazon.in")) &&
    AMAZON_PAY_CONTEXT_REGEX.test(combined)
  ) {
    return true;
  }
  return false;
}

function splitHeadersAndBody(raw: string): [string, string] {
  const crlf = raw.indexOf("\r\n\r\n");
  if (crlf >= 0) return [raw.slice(0, crlf), raw.slice(crlf + 4)];
  const lf = raw.indexOf("\n\n");
  if (lf >= 0) return [raw.slice(0, lf), raw.slice(lf + 2)];
  return ["", raw];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectTextParts(
  contentType: string,
  transferEncoding: string,
  body: string,
  plain: string[],
  html: string[],
  depth: number,
) {
  if (!body || depth > 5) return;
  const lowerCt = contentType.toLowerCase();

  if (lowerCt.includes("multipart/")) {
    const bm = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
    const boundary = bm ? bm[1] || bm[2] : "";
    if (!boundary) return;
    const delim = new RegExp(`--${escapeRegExp(boundary)}`);
    const sections = body.split(delim);
    for (let i = 1; i < sections.length; i++) {
      let section = sections[i];
      if (section.startsWith("--")) break;
      if (section.startsWith("\r\n")) section = section.slice(2);
      else if (section.startsWith("\n")) section = section.slice(1);
      const [hdrsRaw, partBody] = splitHeadersAndBody(section);
      const hdrs = parseHeaderMap(hdrsRaw);
      const disp = (hdrs["content-disposition"] || "").toLowerCase();
      if (disp.includes("attachment")) continue;
      collectTextParts(
        hdrs["content-type"] || "text/plain",
        (hdrs["content-transfer-encoding"] || "").trim().toLowerCase(),
        partBody,
        plain,
        html,
        depth + 1,
      );
    }
    return;
  }

  if (!lowerCt.includes("text/plain") && !lowerCt.includes("text/html") && lowerCt.includes("/")) {
    return;
  }

  const cm = /charset\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const charset = cm ? cm[1] || cm[2] : "utf-8";

  let decoded: string;
  if (transferEncoding.includes("base64")) {
    decoded = decodeBytesWithCharset(decodeBase64Bytes(body), charset);
  } else if (transferEncoding.includes("quoted-printable")) {
    decoded = decodeQuotedPrintable(body, charset);
  } else {
    decoded = body;
  }

  if (lowerCt.includes("text/html")) {
    html.push(decoded);
  } else {
    plain.push(decoded);
  }
}

export function stripHtml(html: string): string {
  if (!html) return "";
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(?:br|p|div|tr|td|li|h[1-6])[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#8377;/g, "₹")
    .replace(/&#x20b9;/gi, "₹")
    .replace(/&inr;/gi, "₹")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const PAYMENT_SIGNAL_REGEX = /(?:₹|rs\.?|inr|upi|debited|credited|paid|sent|trf|transfer|amount|txn)/i;

export function hasPaymentSignal(text: string): boolean {
  if (!text) return false;
  return /\d/.test(text) && PAYMENT_SIGNAL_REGEX.test(text);
}

export function extractPlainText(rawRfc822: string): string {
  if (!rawRfc822) return "";
  const [hdrsRaw, body] = splitHeadersAndBody(rawRfc822);
  const hdrs = parseHeaderMap(hdrsRaw);
  const plain: string[] = [];
  const html: string[] = [];
  collectTextParts(
    hdrs["content-type"] || "text/plain",
    (hdrs["content-transfer-encoding"] || "").trim().toLowerCase(),
    body,
    plain,
    html,
    0,
  );
  const plainJoined = plain.join(" ").trim();
  if (plainJoined && hasPaymentSignal(plainJoined)) {
    return plainJoined.replace(/\s+/g, " ").trim();
  }
  const htmlStripped = stripHtml(html.join(" ")).trim();
  const combined = htmlStripped
    ? plainJoined
      ? `${plainJoined} ${htmlStripped}`
      : htmlStripped
    : plainJoined;
  return combined.replace(/\s+/g, " ").trim();
}
