import { ACCOUNT_MAIL_FROM } from "./accountFrom";

export type SendgridSendResult =
  | { ok: true; messageId: string | null }
  | { ok: false; unconfigured: true }
  | { ok: false; unconfigured: false; status: number };

/**
 * Send one HTML invite through SendGrid.
 * Missing SENDGRID_API_KEY is a hard failure: callers must not tell
 * the user the mail went out. The from identity is the account sender.
 */
export async function sendTheoHtmlEmail(args: {
  toEmail: string;
  subject: string;
  html: string;
}): Promise<SendgridSendResult> {
  const apiKey = process.env.SENDGRID_API_KEY?.trim();
  if (!apiKey) return { ok: false, unconfigured: true };

  const resp = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: args.toEmail }], subject: args.subject }],
      from: { email: ACCOUNT_MAIL_FROM.email, name: ACCOUNT_MAIL_FROM.name },
      content: [{ type: "text/html", value: args.html }],
    }),
  });

  if (!resp.ok) {
    console.error("SendGrid invite", resp.status);
    return { ok: false, unconfigured: false, status: resp.status };
  }

  const messageId = resp.headers.get("x-message-id")?.trim() || null;
  return { ok: true, messageId };
}
