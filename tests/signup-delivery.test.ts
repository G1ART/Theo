/**
 * Signup mail rejections: Daum's 554 E04 is a blocked server, Naver's
 * 550 5.1.1 is a mailbox that does not exist. Those are different
 * messages, and neither one should be treated as a successful send.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  classifySuppressionReason,
  shouldWatchSignupDelivery,
} from "../src/lib/email/signupDelivery";

assert.equal(
  classifySuppressionReason(
    "5.7.1",
    "554 5.7.1 DAS41 149.72.123.24: Your mail is blocked automatically by anti-spam system. (E04)",
  ),
  "mailbox_blocked",
);
assert.equal(
  classifySuppressionReason(
    "5.7.1",
    "554 5.7.1 DAS41 159.183.235.50: Your mail is blocked automatically by anti-spam system. (E04)",
  ),
  "mailbox_blocked",
);
assert.equal(
  classifySuppressionReason(
    "5.1.1",
    "550 5.1.1 No such user. For more information, go to https://help.naver.com/alias/mail/newmail10.naver",
  ),
  "mailbox_missing",
);
assert.equal(
  classifySuppressionReason(
    "5.5.0",
    "550 5.5.0 Requested action not taken: mailbox unavailable",
  ),
  "mailbox_missing",
);

assert.equal(shouldWatchSignupDelivery("person@hanmail.net"), true);
assert.equal(shouldWatchSignupDelivery("person@hanmail.com"), true);
assert.equal(shouldWatchSignupDelivery("person@daum.net"), true);
assert.equal(shouldWatchSignupDelivery("person@naver.com"), true);
assert.equal(shouldWatchSignupDelivery("person@gmail.com"), false);
assert.equal(shouldWatchSignupDelivery("person@icloud.com"), false);

const auth = readFileSync("src/lib/supabase/auth.ts", "utf8");
const deliver = auth.slice(auth.indexOf("export async function deliverSignupConfirmation"));
const rejectCheck = deliver.indexOf("isSignupMailRejectCode");
const resend = deliver.indexOf("supabase.auth.resend");
assert.ok(rejectCheck > 0 && resend > rejectCheck, "a refused inbox must not trigger another send");

const route = readFileSync("src/app/api/auth/signup-link/route.ts", "utf8");
const watch = route.indexOf("watchSuppression");
const send = route.indexOf("https://api.sendgrid.com/v3/mail/send");
assert.ok(watch > 0 && send > watch, "refusal is checked before a second copy is sent");
assert.match(route, /click_tracking: \{ enable: false/);
assert.match(route, /ACCOUNT_MAIL_FROM/);
assert.equal(route.includes("INVITE_FROM_EMAIL"), false);

const accountFrom = readFileSync("src/lib/email/accountFrom.ts", "utf8");
assert.match(accountFrom, /name: "THEO"/);
assert.match(accountFrom, /email: "theo@g-1\.art"/);

const inviteSender = readFileSync("src/lib/email/sendgrid.ts", "utf8");
assert.match(inviteSender, /ACCOUNT_MAIL_FROM/);
assert.equal(inviteSender.includes("process.env.INVITE_FROM_EMAIL"), false);

const priceNotice = readFileSync("src/app/api/price-inquiry-artist-email/route.ts", "utf8");
const interestNotice = readFileSync("src/app/api/artist-profile-interest-email/route.ts", "utf8");
assert.match(priceNotice, /INVITE_FROM_EMAIL/);
assert.match(interestNotice, /INVITE_FROM_EMAIL/);

console.log("signup-delivery: ok");
