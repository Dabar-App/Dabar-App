import { NextResponse } from "next/server";
import webpush from "web-push";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Tells the other members of a group, by push notification, that someone shared something.
//   POST { kind: "post", id }    -> everyone else in the post's group (who has notifications on)
//   POST { kind: "comment", id } -> the author of the post that was commented on
// Only the person who wrote the post or comment can trigger this, only once per item, and only
// within 15 minutes of writing it. The notification never contains what was written, only
// who shared and in which group, so private group content stays inside the app.
// Needs (Vercel env, server only): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const noStore = { "Cache-Control": "no-store" };
const SITE = (process.env.SITE_URL || "https://dabarstudybible.com").replace(/\/+$/, "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FRESH_MS = 15 * 60 * 1000;

const KIND_WORD: Record<string, string> = {
  "Journal page": "a journal page",
  Testimony: "a testimony",
  Encouragement: "an encouragement",
  Question: "a question",
  Verse: "a verse",
  Reflection: "a reflection",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: noStore });
}

export async function POST(req: Request) {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return json({ sent: 0, note: "push not set up" });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in first" }, 401);
  let db;
  try {
    db = supabaseAdmin();
  } catch {
    return json({ error: "Accounts are not set up yet" }, 503);
  }
  const { data: u, error: ue } = await db.auth.getUser(token);
  const me = u?.user?.id;
  if (ue || !me) return json({ error: "Sign in first" }, 401);

  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  const kind = b.kind === "comment" ? "comment" : "post";
  const id = String(b.id || "");
  if (!UUID.test(id)) return json({ error: "Bad request" }, 400);

  // Look up only the details needed to address the notification (never the text).
  let groupId: string, authorId: string, createdAt: string, recipients: string[], what: string;
  if (kind === "post") {
    const { data: p } = await db.from("group_posts").select("group_id,user_id,kind,created_at").eq("id", id).maybeSingle();
    if (!p) return json({ error: "Not found" }, 404);
    ({ group_id: groupId, user_id: authorId, created_at: createdAt } = p);
    what = "shared " + (KIND_WORD[p.kind as string] || "something");
    const { data: mem } = await db.from("group_members").select("user_id").eq("group_id", groupId);
    recipients = (mem || []).map((m) => m.user_id).filter((x) => x !== me);
  } else {
    const { data: c } = await db.from("post_comments").select("post_id,group_id,user_id,created_at").eq("id", id).maybeSingle();
    if (!c) return json({ error: "Not found" }, 404);
    ({ group_id: groupId, user_id: authorId, created_at: createdAt } = c);
    const { data: p } = await db.from("group_posts").select("user_id").eq("id", c.post_id).maybeSingle();
    what = "commented on your post";
    recipients = p && p.user_id !== me ? [p.user_id] : [];
  }
  if (authorId !== me) return json({ error: "Only the author can notify" }, 403);
  if (Date.now() - Date.parse(createdAt) > FRESH_MS) return json({ sent: 0, note: "too old" });
  if (!recipients.length) return json({ sent: 0 });

  // Once per post or comment.
  const { error: dupe } = await db.from("notify_log").insert({ id });
  if (dupe) return json({ sent: 0, note: "already sent" });

  // People who turned group notifications off are skipped.
  const { data: offs } = await db.from("profiles").select("id").in("id", recipients).eq("group_notify", false);
  const off = new Set((offs || []).map((x) => x.id));
  recipients = recipients.filter((r) => !off.has(r));
  if (!recipients.length) return json({ sent: 0 });

  const [{ data: g }, { data: who }, { data: subs }] = await Promise.all([
    db.from("groups").select("name").eq("id", groupId).maybeSingle(),
    db.from("group_members").select("display_name").eq("group_id", groupId).eq("user_id", me).maybeSingle(),
    db.from("push_subscriptions").select("endpoint,p256dh,auth").in("user_id", recipients),
  ]);
  const name = (who?.display_name || "Someone").split(" ")[0].slice(0, 40);
  const group = (g?.name || "your group").slice(0, 60);
  const payload = JSON.stringify({
    title: kind === "post" ? `New in ${group}` : `${name} commented`,
    body: kind === "post" ? `${name} ${what}. Tap to see it.` : `${name} ${what} in ${group}.`,
    url: SITE + "/#community",
    tag: "dabar-group-" + groupId,
  });

  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:hello@dabarstudybible.com", process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  let sent = 0;
  const gone: string[] = [];
  const list = subs || [];
  const res = await Promise.allSettled(
    list.map((s) => webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24 * 2 }))
  );
  res.forEach((r, j) => {
    if (r.status === "fulfilled") sent++;
    else {
      const code = (r.reason as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) gone.push(list[j].endpoint);
    }
  });
  if (gone.length) await db.from("push_subscriptions").delete().in("endpoint", gone);
  return json({ sent });
}
