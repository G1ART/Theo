/**
 * From identity for mail this app sends itself: account activation
 * and artist or delegation invites.
 *
 * Supabase Auth mail (confirm signup, magic link, recovery, email
 * change) uses the project SMTP sender, set to the same identity.
 *
 * Artwork notices (price inquiry, profile interest) stay on
 * INVITE_FROM_EMAIL and do not use this identity.
 */
export const ACCOUNT_MAIL_FROM = {
  email: "theo@g-1.art",
  name: "THEO",
} as const;
