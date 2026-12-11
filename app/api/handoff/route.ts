import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/handoff
// Moves a finished email-link sign-in from the browser that opened the link to the
// Dabar window that asked for it (for example the iPhone home-screen app, which does
// not share storage with Safari). The random nonce is created by the waiting app and
// travels only inside the sign-in link, so only someone with that email can use it.
//   { action: "store",  nonce, refresh_token }  + Authorization: Bearer <access token>
//   { action: "claim",  nonce }                 -> { refresh_token } once, within 15 minutes
//   { action: "status", nonce }                 -> { state: "waiting" | "claimed" | "none" }
//   { action: "cancel", nonce }                 + Authorization: Bearer <access token>
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const NONCE = /^[a-f0-9]{32,64}$/;
const TTL = 15 * 60 * 1000;
const out = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

export async function POST(req: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {}
  const action = String(body.action || "");
  const nonce = String(body.nonce || "");
  if (!NONCE.test(nonce)) return out({ error: "Bad request" }, 400);

  let db;
  try {
    db = supabaseAdmin();
  } catch {
    return out({ error: "Accounts are not set up yet" }, 503);
  }
  const since = new Date(Date.now() - TTL).toISOString();

  const who = async () => {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return null;
    const { data, error } = await db.auth.getUser(token);
    return error ? null : data?.user ?? null;
  };

  if (action === "store") {
    const user = await who();
    const rt = String(body.refresh_token || "");
    if (!user || !rt || rt.length > 512) return out({ error: "Sign in first" }, 401);
    await db.from("auth_handoff").delete().lt("created_at", since);
    const { error } = await db.from("auth_handoff").insert({ nonce, user_id: user.id, refresh_token: rt });
    if (error) {
      console.error("handoff store failed:", error.code || "", error.message || "", error.hint || "");
      return out({ error: "Could not store" }, error.code === "23505" ? 409 : 500);
    }
    return out({ ok: true });
  }

  if (action === "claim") {
    const { data: row, error: claimErr } = await db
      .from("auth_handoff")
      .select("refresh_token")
      .eq("nonce", nonce)
      .eq("claimed", false)
      .gte("created_at", since)
      .maybeSingle();
    if (claimErr) console.error("handoff claim failed:", claimErr.code || "", claimErr.message || "");
    if (!row?.refresh_token) return out({ pending: true });
    // Claim it only if nobody else did in the meantime.
    const { data: won } = await db
      .from("auth_handoff")
      .update({ claimed: true, refresh_token: null })
      .eq("nonce", nonce)
      .eq("claimed", false)
      .select("nonce");
    if (!won || !won.length) return out({ pending: true });
    return out({ refresh_token: row.refresh_token });
  }

  if (action === "status") {
    const { data: row } = await db.from("auth_handoff").select("claimed,created_at").eq("nonce", nonce).maybeSingle();
    if (!row || Date.parse(row.created_at) < Date.now() - TTL) return out({ state: "none" });
    return out({ state: row.claimed ? "claimed" : "waiting" });
  }

  if (action === "cancel") {
    const user = await who();
    if (!user) return out({ error: "Sign in first" }, 401);
    await db.from("auth_handoff").delete().eq("nonce", nonce).eq("user_id", user.id).eq("claimed", false);
    return out({ ok: true });
  }

  return out({ error: "Bad request" }, 400);
}
