import { NextResponse } from "next/server";
import { adminEmails, supabaseAdmin } from "@/lib/supabase/admin";

// GET /api/admin/stats  (Authorization: Bearer <the signed-in user's access token>)
// Usage insights for the admins listed in ADMIN_EMAILS. Counts and recent sign-ups only:
// it never reads journals, notes, highlights or group posts.
export const dynamic = "force-dynamic";

const DAY = 864e5;
const noStore = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ error: "Sign in first" }, { status: 401, headers: noStore });

  let db;
  try {
    db = supabaseAdmin();
  } catch {
    return NextResponse.json({ error: "Accounts are not set up yet" }, { status: 503, headers: noStore });
  }

  const { data: who, error: authErr } = await db.auth.getUser(token);
  const email = who?.user?.email?.toLowerCase();
  if (authErr || !email) return NextResponse.json({ error: "Sign in first" }, { status: 401, headers: noStore });
  if (!adminEmails().includes(email)) return NextResponse.json({ error: "Not an admin" }, { status: 403, headers: noStore });

  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const count = async (table: string, col?: string, since?: number) => {
    let q = db.from(table).select("*", { count: "exact", head: true });
    if (col && since) q = q.gte(col, iso(since));
    const { count: n, error } = await q;
    if (error) throw error;
    return n ?? 0;
  };

  try {
    const [total, new7, new30, active1, active7, active30, groups, members, posts, prayers] = await Promise.all([
      count("profiles"),
      count("profiles", "created_at", now - 7 * DAY),
      count("profiles", "created_at", now - 30 * DAY),
      count("profiles", "last_seen_at", now - 1 * DAY),
      count("profiles", "last_seen_at", now - 7 * DAY),
      count("profiles", "last_seen_at", now - 30 * DAY),
      count("groups"),
      count("group_members"),
      count("group_posts"),
      count("group_prayers"),
    ]);

    // Sign-ups per day for the last 30 days (dates only).
    const { data: recentRows, error: e1 } = await db
      .from("profiles")
      .select("created_at")
      .gte("created_at", iso(now - 30 * DAY))
      .order("created_at", { ascending: true })
      .limit(10000);
    if (e1) throw e1;
    const perDay: Record<string, number> = {};
    for (let i = 29; i >= 0; i--) perDay[iso(now - i * DAY).slice(0, 10)] = 0;
    for (const r of recentRows || []) {
      const d = String(r.created_at).slice(0, 10);
      if (d in perDay) perDay[d]++;
    }

    // The 20 newest accounts: name, email and dates (needed to know who has joined).
    const { data: latest, error: e2 } = await db
      .from("profiles")
      .select("name,email,created_at,last_seen_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (e2) throw e2;

    return NextResponse.json(
      {
        asOf: iso(now),
        users: { total, new7, new30, active1, active7, active30 },
        groups: { total: groups, members, posts, prayers },
        signupsPerDay: Object.entries(perDay).map(([date, n]) => ({ date, n })),
        latest: latest || [],
      },
      { headers: noStore },
    );
  } catch {
    return NextResponse.json({ error: "Could not load insights" }, { status: 500, headers: noStore });
  }
}
