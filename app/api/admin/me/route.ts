import { NextResponse } from "next/server";
import { adminEmails, supabaseAdmin } from "@/lib/supabase/admin";

// GET /api/admin/me  (Authorization: Bearer <access token>) -> { admin: boolean }
// A quick check used to show the Insights link. It reads nothing but the caller's own email.
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };
const mask = (e: string) => e.replace(/^(.)[^@]*(@.).*(\..+)$/, "$1***$2***$3");

export async function GET(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ admin: false }, { headers: noStore });
  let db;
  try {
    db = supabaseAdmin();
  } catch {
    console.error("admin/me: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing");
    return NextResponse.json({ admin: false, reason: "not-configured" }, { headers: noStore });
  }
  const { data, error } = await db.auth.getUser(token);
  const email = data?.user?.email?.toLowerCase();
  if (error || !email) {
    console.error("admin/me: could not verify the sign-in token", error?.message || "");
    return NextResponse.json({ admin: false }, { headers: noStore });
  }
  const list = adminEmails();
  const admin = list.includes(email);
  if (!admin) console.log(`admin/me: ${mask(email)} is not in ADMIN_EMAILS (${list.length} entr${list.length === 1 ? "y" : "ies"}: ${list.map(mask).join(", ")})`);
  return NextResponse.json({ admin }, { headers: noStore });
}
