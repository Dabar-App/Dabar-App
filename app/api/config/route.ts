import { NextResponse } from "next/server";

// GET /api/config
// Tells the app where Supabase is. The anon key is designed to be public: every table is
// protected by Row Level Security (see supabase/schema.sql). The service role key is never sent.
export const dynamic = "force-dynamic";

export async function GET() {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    // Accounts are off until Supabase is configured; the app runs in on-device mode.
    return NextResponse.json({ accounts: false }, { headers: { "Cache-Control": "no-store" } });
  }
  // ACCOUNT_REQUIRED=1: everyone signs in (free) before using the app.
  // EMAIL_CODE=1: the sign-in email shows a 6-digit code (needs the Supabase email template with {{ .Token }}).
  const accountRequired = process.env.ACCOUNT_REQUIRED === "1";
  const emailCode = process.env.EMAIL_CODE === "1";
  // The VAPID public key lets the app subscribe to push notifications. It is public by design;
  // the private key stays on the server.
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || "";
  return NextResponse.json({ accounts: true, url, anonKey, accountRequired, emailCode, vapidPublicKey }, { headers: { "Cache-Control": "no-store" } });
}
