import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/open  { mode: "app"|"browser", device }  (Authorization: Bearer <token> if signed in)
// Records one app open for Insights, with the approximate country and city that Vercel works out
// from the internet connection. The IP address itself is never stored.
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

const clean = (v: string | null, max: number) => {
  if (!v) return null;
  let s = v;
  try {
    s = decodeURIComponent(v);
  } catch {}
  s = s.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);
  return s || null;
};

export async function POST(req: Request) {
  let db;
  try {
    db = supabaseAdmin();
  } catch {
    return NextResponse.json({ ok: false }, { status: 503, headers: noStore });
  }
  let b: Record<string, unknown> = {};
  try {
    b = await req.json();
  } catch {}
  const mode = b.mode === "app" ? "app" : "browser";
  const device = typeof b.device === "string" ? b.device.slice(0, 64) : null;
  const country = clean(req.headers.get("x-vercel-ip-country"), 2)?.toUpperCase() || null;
  const city = clean(req.headers.get("x-vercel-ip-city"), 80);

  let userId: string | null = null;
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (token) {
    const { data } = await db.auth.getUser(token);
    userId = data?.user?.id || null;
  }

  const { error } = await db.from("app_opens").insert({ user_id: userId, device, mode, country, city });
  if (error) {
    // Older database without the country/city columns: still record the open.
    await db.from("app_opens").insert({ user_id: userId, device, mode });
  }
  if (userId && country) {
    await db.from("profiles").update({ country, city }).eq("id", userId);
  }
  return NextResponse.json({ ok: true }, { headers: noStore });
}
