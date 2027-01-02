import assert from "node:assert/strict";
import { Duplex } from "node:stream";
import { describe, it } from "node:test";
import {
  decodeHeaderValue,
  detectEmailProvider,
  extractPlainText,
  isVerifiedPaymentEmailHeader,
  normalizeImapPassword,
  parseEmailTimestamp,
} from "../../../../shared/email-mime";
import { parseEmailAlertText, suggestCategoryForUpi } from "../upi-parser";
import {
  isBlockedIpAddress,
  runImapFetchOverStream,
  runImapVerifyOverStream,
} from "../../../../server/email-imap";

function createMockImapServer(
  handler: (line: string, tag: string, cmd: string) => string | string[],
) {
  const receivedCommands: string[] = [];
  let clientBuf = "";
  const stream = new Duplex({
    read() {},
    write(chunk, _encoding, callback) {
      clientBuf += chunk.toString("utf8");
      while (clientBuf.includes("\r\n")) {
        const idx = clientBuf.indexOf("\r\n");
        const line = clientBuf.slice(0, idx);
        clientBuf = clientBuf.slice(idx + 2);
        receivedCommands.push(line);
        const spaceIdx = line.indexOf(" ");
        const tag = spaceIdx >= 0 ? line.slice(0, spaceIdx) : "A000";
        const cmd = spaceIdx >= 0 ? line.slice(spaceIdx + 1) : line;
        const resp = handler(line, tag, cmd);
        const parts = Array.isArray(resp) ? resp : [resp];
        queueMicrotask(() => {
          for (const p of parts) {
            stream.push(Buffer.from(p, "latin1"));
          }
        });
      }
      callback();
    },
  });
  queueMicrotask(() => {
    stream.push(Buffer.from("* OK Mock IMAP4rev1 Ready\r\n", "latin1"));
  });
  return { stream, receivedCommands };
}

function makeLiteralResponse(seq: number, extra: string, payload: string): string {
  const byteLen = Buffer.byteLength(payload, "latin1");
  return `* ${seq} FETCH (${extra}{${byteLen}}\r\n${payload})\r\n`;
}

describe("Email Provider Detection & MIME Extraction", () => {
  it("detects Gmail, Yahoo India, Zoho, iCloud, Fastmail, Outlook OAuth notice, and custom hosts", () => {
    assert.equal(detectEmailProvider("user@gmail.com").host, "imap.gmail.com");
    assert.equal(detectEmailProvider("user@yahoo.co.in").host, "imap.mail.yahoo.com");
    assert.equal(detectEmailProvider("user@zoho.in").host, "imap.zoho.in");
    assert.equal(detectEmailProvider("user@zohomail.com").host, "imap.zoho.com");
    assert.equal(detectEmailProvider("user@icloud.com").host, "imap.mail.me.com");
    assert.equal(detectEmailProvider("user@fastmail.com").host, "imap.fastmail.com");
    const outlook = detectEmailProvider("user@outlook.com");
    assert.equal(outlook.host, "outlook.office365.com");
    assert.equal(outlook.requiresOAuthNotice, true);
    const custom = detectEmailProvider("me@mycompany.org");
    assert.equal(custom.id, "custom");
    assert.equal(custom.host, "imap.mycompany.org");
  });

  it("normalizes Gmail app passwords by removing spaces and trims other hosts", () => {
    assert.equal(normalizeImapPassword("abcd efgh ijkl mnop", "imap.gmail.com"), "abcdefghijklmnop");
    assert.equal(normalizeImapPassword("  my pass  ", "imap.mail.yahoo.com"), "my pass");
  });

  it("decodes RFC 2047 UTF-8 Base64 and Quoted-Printable headers including ₹", () => {
    const b64Subject = `=?UTF-8?B?${Buffer.from("You paid ₹120 to Chai Point", "utf8").toString("base64")}?=`;
    assert.equal(decodeHeaderValue(b64Subject), "You paid ₹120 to Chai Point");

    const qpSubject = "=?UTF-8?Q?Alert:_=E2=82=B985?= =?UTF-8?Q?_debited?=";
    assert.equal(decodeHeaderValue(qpSubject), "Alert: ₹85 debited");
  });

  it("extracts plain text from multipart MIME, decodes QP/Base64 HTML, and skips attachments", () => {
    const rawMultipart = [
      'From: HDFC Bank <alerts@hdfcbank.net>',
      'Content-Type: multipart/mixed; boundary="BOUND1"',
      "",
      "--BOUND1",
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "<div>Rs.120.00 debited from account **1234 to VPA tea@okicici CHAI POINT on 01=2D01=2D27</div>",
      "--BOUND1",
      'Content-Type: text/plain; charset=UTF-8; name="statement.txt"',
      'Content-Disposition: attachment; filename="statement.txt"',
      "",
      "Paid Rs.99999.00 attachment decoy",
      "--BOUND1--",
      "",
    ].join("\r\n");

    const plain = extractPlainText(rawMultipart);
    assert.ok(plain.includes("Rs.120.00 debited"));
    assert.ok(plain.includes("CHAI POINT"));
    assert.equal(plain.includes("99999"), false);

    const b64Body = Buffer.from("Paid ₹45.00 to Swiggy via Google Pay", "utf8").toString("base64");
    const rawB64 = [
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      b64Body,
    ].join("\r\n");
    assert.equal(extractPlainText(rawB64), "Paid ₹45.00 to Swiggy via Google Pay");
  });

  it("parses email timestamps including IST timezone", () => {
    const ts = parseEmailTimestamp("Fri, 02 Jan 2027 10:30:00 IST");
    assert.ok(ts > 0);
  });

  it("gates email headers strictly against verified banks/UPI apps and blocks webmail", () => {
    assert.equal(
      isVerifiedPaymentEmailHeader("HDFC Bank InstaAlerts <alerts@hdfcbank.net>", "Rs.120 debited"),
      true,
    );
    assert.equal(
      isVerifiedPaymentEmailHeader("HDFC Alerts <alerts@hdfc.bank.in>", "UPI Transaction alert"),
      true,
    );
    assert.equal(
      isVerifiedPaymentEmailHeader("Google Pay <payments-noreply@google.com>", "You paid ₹80 to Chai"),
      true,
    );
    assert.equal(
      isVerifiedPaymentEmailHeader("Google <no-reply@accounts.google.com>", "New sign-in alert"),
      false,
    );
    assert.equal(
      isVerifiedPaymentEmailHeader("Amit Sharma <amit@gmail.com>", "HDFC Bank paid ₹200"),
      false,
    );
    assert.equal(
      isVerifiedPaymentEmailHeader("Friend <friend@yahoo.com>", "You paid ₹200"),
      false,
    );
    assert.equal(
      isVerifiedPaymentEmailHeader("Friend <friend@outlook.com>", "UPI alert Rs.500"),
      false,
    );
  });
});

describe("Email Alert Parser & Label Precedence", () => {
  it("parses HDFC <= ₹500 email and keeps HDFC label even with @paytm VPA", () => {
    const parsed = parseEmailAlertText({
      from: "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
      subject: "View: Account update for your HDFC Bank A/c",
      body: "Rs.120.00 has been debited from account **1234 to VPA tea@paytm CHAI POINT on 02-01-27. Ref 700123456789",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(parsed);
    assert.equal(parsed.amount, 120);
    assert.equal(parsed.type, "expense");
    assert.equal(parsed.upiAppLabel, "HDFC Bank Email");
    assert.equal(parsed.merchant, "CHAI POINT");
    assert.equal(parsed.merchant.includes("@"), false);
    assert.equal(suggestCategoryForUpi(parsed.merchant, parsed.type, parsed.partyType).category, "Food & Dining");
  });

  it("parses official Google Pay email alerts", () => {
    const parsed = parseEmailAlertText({
      from: "Google Pay <payments-noreply@google.com>",
      subject: "You paid ₹65.00 to Zomato",
      body: "You paid ₹65.00 to Zomato. Transaction ID: 402398765432",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(parsed);
    assert.equal(parsed.amount, 65);
    assert.equal(parsed.type, "expense");
    assert.equal(parsed.upiAppLabel, "Google Pay Email");
    assert.equal(parsed.merchant, "Zomato");
  });

  it("rejects personal emails, casual bank mentions, e-statements, and OTPs", () => {
    assert.equal(
      parseEmailAlertText({
        from: "Amit <amit@gmail.com>",
        subject: "Lunch",
        body: "I went to HDFC Bank and paid ₹200 for coffee",
      }),
      null,
    );
    assert.equal(
      parseEmailAlertText({
        from: "HDFC Bank <alerts@hdfcbank.net>",
        subject: "Your monthly e-statement",
        body: "Total due Rs. 4,500.00 on account **1234",
      }),
      null,
    );
    assert.equal(
      parseEmailAlertText({
        from: "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
        subject: "OTP Alert",
        body: "Your OTP for INR 250.00 transaction is 654321",
      }),
      null,
    );
  });
});

describe("IMAP SSRF Protection & Mock Stream Protocol", () => {
  it("blocks private, loopback, metadata, multicast, and mapped IPv6 addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "169.254.169.254",
      "192.168.1.1",
      "172.16.5.4",
      "::1",
      "fc00::1",
      "::ffff:127.0.0.1",
    ]) {
      assert.equal(isBlockedIpAddress(ip), true, `Expected ${ip} to be blocked`);
    }
    assert.equal(isBlockedIpAddress("142.250.1.1"), false);
  });

  it("verifies login and EXAMINE INBOX and handles authentication failure", async () => {
    const okServer = createMockImapServer((_line, tag, cmd) => {
      if (cmd.startsWith("LOGIN ")) return `${tag} OK Authenticated\r\n`;
      if (cmd.startsWith("EXAMINE ")) {
        return ["* 42 EXISTS\r\n", `${tag} OK [READ-ONLY] EXAMINE completed\r\n`];
      }
      if (cmd.startsWith("LOGOUT")) return `${tag} OK Bye\r\n`;
      return `${tag} OK\r\n`;
    });
    const okRes = await runImapVerifyOverStream(okServer.stream, "me@gmail.com", "pass1234");
    assert.equal(okRes.ok, true);
    assert.equal(okRes.totalMessages, 42);
    assert.ok(okServer.receivedCommands.some((c) => c.includes('EXAMINE "INBOX"')));

    const failServer = createMockImapServer((_line, tag, cmd) => {
      if (cmd.startsWith("LOGIN ")) return `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`;
      if (cmd.startsWith("LOGOUT")) return `${tag} OK Bye\r\n`;
      return `${tag} NO\r\n`;
    });
    const failRes = await runImapVerifyOverStream(failServer.stream, "me@gmail.com", "wrong");
    assert.equal(failRes.ok, false);
    assert.ok(failRes.error?.toLowerCase().includes("app password"));
  });

  it("fetches only verified payment alerts in range using read-only EXAMINE and BODY.PEEK", async () => {
    const todayStart = new Date("2027-01-02T00:00:00.000Z").getTime();
    const todayEnd = new Date("2027-01-02T23:59:59.999Z").getTime();

    const hdr1 = "From: Friend <friend@gmail.com>\r\nSubject: Weekend dinner plans\r\nDate: Sat, 02 Jan 2027 09:00:00 +0000\r\n\r\n";
    const hdr2 = "From: HDFC Bank InstaAlerts <alerts@hdfcbank.net>\r\nSubject: Account update\r\nDate: Sat, 02 Jan 2027 10:15:00 +0000\r\n\r\n";
    const hdr3 = "From: HDFC Bank InstaAlerts <alerts@hdfcbank.net>\r\nSubject: Account update\r\nDate: Thu, 31 Dec 2026 10:15:00 +0000\r\n\r\n";

    const body2 =
      "Content-Type: text/plain; charset=UTF-8\r\n\r\nRs.185.00 has been debited from account **4321 to VPA tea@okicici CHAI POINT on 02-01-27. Ref 700987654321";

    const server = createMockImapServer((_line, tag, cmd) => {
      if (cmd.startsWith("LOGIN ")) return `${tag} OK Authenticated\r\n`;
      if (cmd.startsWith("EXAMINE ")) {
        return ["* 3 EXISTS\r\n", `${tag} OK [READ-ONLY] Done\r\n`];
      }
      if (cmd.startsWith("SEARCH ")) {
        return ["* SEARCH 1 2 3\r\n", `${tag} OK SEARCH completed\r\n`];
      }
      if (cmd.startsWith("FETCH 1,2,3 ")) {
        return [
          makeLiteralResponse(1, 'INTERNALDATE "02-Jan-2027 09:00:00 +0000" BODY[HEADER.FIELDS (FROM SUBJECT DATE)] ', hdr1),
          makeLiteralResponse(2, 'INTERNALDATE "02-Jan-2027 10:15:00 +0000" BODY[HEADER.FIELDS (FROM SUBJECT DATE)] ', hdr2),
          makeLiteralResponse(3, 'INTERNALDATE "31-Dec-2026 10:15:00 +0000" BODY[HEADER.FIELDS (FROM SUBJECT DATE)] ', hdr3),
          `${tag} OK FETCH completed\r\n`,
        ];
      }
      if (cmd.startsWith("FETCH 2 ")) {
        return [makeLiteralResponse(2, "BODY[]<0> ", body2), `${tag} OK FETCH completed\r\n`];
      }
      if (cmd.startsWith("LOGOUT")) return `${tag} OK Bye\r\n`;
      return `${tag} BAD Unexpected command ${cmd}\r\n`;
    });

    const result = await runImapFetchOverStream(
      server.stream,
      "me@gmail.com",
      "pass1234",
      todayStart,
      todayEnd,
    );
    assert.equal(result.scannedInRange, 2); // seq 1 and seq 2 in Today; seq 3 excluded
    assert.equal(result.matchedAlerts, 1); // only seq 2 matched verified header
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].amount, 185);
    assert.equal(result.items[0].merchant, "CHAI POINT");
    assert.equal(result.items[0].upiAppLabel, "HDFC Bank Email");

    // Verify strictly read-only commands & personal email body NEVER fetched
    assert.ok(server.receivedCommands.some((c) => c.includes('EXAMINE "INBOX"')));
    assert.ok(server.receivedCommands.every((c) => !c.includes("SELECT ")));
    assert.ok(server.receivedCommands.every((c) => !c.startsWith("A") || !/FETCH 1 /.test(c)));
    assert.ok(server.receivedCommands.every((c) => !/FETCH 3 /.test(c)));
    assert.ok(server.receivedCommands.some((c) => /FETCH 2 \(BODY\.PEEK\[\]<0\.\d+>\)/.test(c)));
  });

  it("falls back to text/html when text/plain is boilerplate without payment signals", () => {
    const rawHtmlFallback = [
      "From: HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
      'Content-Type: multipart/alternative; boundary="ALT1"',
      "",
      "--ALT1",
      "Content-Type: text/plain; charset=UTF-8",
      "",
      "Please view this email in an HTML compatible email client.",
      "--ALT1",
      "Content-Type: text/html; charset=UTF-8",
      "",
      "<div>Rs.100.00 has been debited from account **1234 to VPA chai@okicici CHAI POINT on 02-01-27.</div>",
      "--ALT1--",
      "",
    ].join("\r\n");

    const extracted = extractPlainText(rawHtmlFallback);
    assert.ok(extracted.includes("Rs.100.00 has been debited"));
    const parsed = parseEmailAlertText({
      from: "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
      subject: "Account update",
      body: extracted,
      timestamp: 1_700_000_000_000,
    });
    assert.ok(parsed);
    assert.equal(parsed.amount, 100);
    assert.equal(parsed.type, "expense");
    assert.equal(parsed.merchant, "CHAI POINT");
    assert.equal(suggestCategoryForUpi(parsed.merchant, parsed.type, parsed.partyType).category, "Food & Dining");
  });
});
