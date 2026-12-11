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
  return NextResponse.json({ accounts: true, url, anonKey }, { headers: { "Cache-Control": "no-store" } });
}
