/**
 * How a signup verification address was refused by the receiving server.
 *
 * mailbox_blocked: the server accepted the SMTP conversation far enough
 * to apply an anti-spam rule (Daum/Hanmail 554 5.7.1 E04).
 * mailbox_missing: the address itself cannot take mail (550 5.1.1 /
 * 5.5.0). Resending to either of these does not produce an inbox.
 */

export type SignupMailRejectCode = "mailbox_blocked" | "mailbox_missing";

const WATCH_DOMAINS = new Set([
  "hanmail.net",
  "hanmail.com",
  "daum.net",
  "naver.com",
  "kakao.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
]);

export function emailDomain(email: string): string {
  return email.split("@")[1]?.trim().toLowerCase() ?? "";
}

/**
 * Domains where the first Supabase SMTP attempt is often refused within
 * a few seconds. The signup link route waits for that result before it
 * sends a second copy.
 */
export function shouldWatchSignupDelivery(email: string): boolean {
  return WATCH_DOMAINS.has(emailDomain(email));
}

export function classifySuppressionReason(
  status: string,
  reason: string,
): SignupMailRejectCode {
  const blob = `${status} ${reason}`.toLowerCase();
  if (
    blob.includes("5.1.1") ||
    blob.includes("5.5.0") ||
    blob.includes("no such user") ||
    blob.includes("mailbox unavailable") ||
    blob.includes("user unknown")
  ) {
    return "mailbox_missing";
  }
  return "mailbox_blocked";
}

export function isSignupMailRejectCode(value: unknown): value is SignupMailRejectCode {
  return value === "mailbox_blocked" || value === "mailbox_missing";
}
