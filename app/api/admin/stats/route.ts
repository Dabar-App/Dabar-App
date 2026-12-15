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
  const problems: string[] = [];
  const iso = (ms: number) => new Date(ms).toISOString();
  const count = async (table: string, col?: string, since?: number) => {
    let q = db.from(table).select("*", { count: "exact", head: true });
    if (col && since) q = q.gte(col, iso(since));
    const { count: n, error } = await q;
    if (error) {
      problems.push(`${table}${col ? "." + col : ""} (${error.code || error.message || "missing?"})`);
      return 0;
    }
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

    // App opens (visits by signed-in people): totals, unique people, installed-app share, per day.
    const opensSince = async (since: number) => {
      const { data, error } = await db
        .from("app_opens")
        .select("*")
        .gte("opened_at", iso(since))
        .order("opened_at", { ascending: true })
        .limit(50000);
      if (error) {
        problems.push(`app_opens (${error.code || error.message || "missing?"})`);
        return [];
      }
      return data || [];
    };
    const opens30 = await opensSince(now - 30 * DAY);
    const inLast = (ms: number) => opens30.filter((o) => Date.parse(String(o.opened_at)) >= now - ms);
    const who = (r: { user_id: string | null; device: string | null }) => r.user_id || "d:" + (r.device || "?");
    const uniq = (rows: { user_id: string | null; device: string | null }[]) => new Set(rows.map(who)).size;
    const signedInShare = opens30.length ? Math.round((opens30.filter((o) => o.user_id).length / opens30.length) * 100) : 0;
    const o1 = inLast(DAY), o7 = inLast(7 * DAY);
    const opensPerDay: Record<string, number> = {};
    for (let i = 29; i >= 0; i--) opensPerDay[iso(now - i * DAY).slice(0, 10)] = 0;
    for (const o of opens30) {
      const d = String(o.opened_at).slice(0, 10);
      if (d in opensPerDay) opensPerDay[d]++;
    }
    const appShare = opens30.length ? Math.round((opens30.filter((o) => o.mode === "app").length / opens30.length) * 100) : 0;
    const visits = {
      today: o1.length, week: o7.length, month: opens30.length,
      peopleToday: uniq(o1), peopleWeek: uniq(o7), peopleMonth: uniq(opens30),
      appShare,
      signedInShare,
      perDay: Object.entries(opensPerDay).map(([date, n]) => ({ date, n })),
    };

    // Sign-ups per day for the last 30 days (dates only).
    const { data: recentRows, error: e1 } = await db
      .from("profiles")
      .select("created_at")
      .gte("created_at", iso(now - 30 * DAY))
      .order("created_at", { ascending: true })
      .limit(10000);
    if (e1) problems.push("profiles.created_at (" + (e1.code || "?") + ")");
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
    if (e2) problems.push("profiles latest (" + (e2.code || "?") + ")");

    if (problems.length) console.error("admin/stats: some parts could not load:", problems.join(", "));
    // Where people are: approximate country and city (from the internet connection, never the IP).
    const places = await (async () => {
      const { data, error } = await db.from("profiles").select("country,city").limit(50000);
      if (error) {
        problems.push(`profiles.country (${error.code || error.message || "missing?"})`);
        return null;
      }
      const countries: Record<string, number> = {}, cities: Record<string, { country: string; n: number }> = {};
      let unknown = 0;
      for (const r of data || []) {
        if (!r.country) { unknown++; continue; }
        countries[r.country] = (countries[r.country] || 0) + 1;
        if (r.city) {
          const k = `${r.city}|${r.country}`;
          cities[k] = cities[k] || { country: r.country, n: 0 };
          cities[k].n++;
        }
      }
      // Visitors in the last 30 days (with or without an account), one per person or device.
      const seen = new Map<string, string>();
      for (const o of opens30 as { user_id: string | null; device: string | null; country?: string | null }[]) {
        if (o.country) seen.set(o.user_id || "d:" + (o.device || "?"), o.country);
      }
      const visitorCountries: Record<string, number> = {};
      for (const c of seen.values()) visitorCountries[c] = (visitorCountries[c] || 0) + 1;
      const top = (o: Record<string, number>) => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, 15).map(([code, n]) => ({ code, n }));
      return {
        countries: top(countries),
        cities: Object.entries(cities).sort((x, y) => y[1].n - x[1].n).slice(0, 15).map(([k, v]) => ({ city: k.split("|")[0], country: v.country, n: v.n })),
        unknown,
        visitorCountries: top(visitorCountries),
      };
    })();

    return NextResponse.json(
      {
        asOf: iso(now),
        places,
        users: { total, new7, new30, active1, active7, active30 },
        groups: { total: groups, members, posts, prayers },
        visits,
        signupsPerDay: Object.entries(perDay).map(([date, n]) => ({ date, n })),
        latest: latest || [],
        problems,
      },
      { headers: noStore },
    );
  } catch (err) {
    console.error("admin/stats failed:", err instanceof Error ? err.message : JSON.stringify(err));
    return NextResponse.json({ error: "Could not load insights" }, { status: 500, headers: noStore });
  }
}
