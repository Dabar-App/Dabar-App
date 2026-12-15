import { NextResponse } from "next/server";
import webpush from "web-push";
import { adminEmails, supabaseAdmin } from "@/lib/supabase/admin";
import { updateEmailHtml, updateEmailText } from "@/lib/updates/email";

// Admin-only: send an update to everyone as a push notification, an email, or both.
//   GET  -> how many people each channel would reach, and whether each channel is set up.
//   POST { channel: "push"|"email"|"both", title, body, url, button, test } -> sends.
//        test: true sends only to the admin who is signed in.
// Needs (Vercel env, server only): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT for push;
// RESEND_API_KEY and EMAIL_FROM for email. Never put these in the app or in chat.
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const noStore = { "Cache-Control": "no-store" };
const SITE = (process.env.SITE_URL || "https://dabarstudybible.com").replace(/\/+$/, "");

async function requireAdmin(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return { err: NextResponse.json({ error: "Sign in first" }, { status: 401, headers: noStore }) };
  let db;
  try {
    db = supabaseAdmin();
  } catch {
    return { err: NextResponse.json({ error: "Accounts are not set up yet" }, { status: 503, headers: noStore }) };
  }
  const { data, error } = await db.auth.getUser(token);
  const email = data?.user?.email?.toLowerCase();
  if (error || !email) return { err: NextResponse.json({ error: "Sign in first" }, { status: 401, headers: noStore }) };
  if (!adminEmails().includes(email)) return { err: NextResponse.json({ error: "Not an admin" }, { status: 403, headers: noStore }) };
  return { db, email, userId: data.user!.id };
}

const pushReady = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
const emailReady = () => !!process.env.RESEND_API_KEY;

export async function GET(req: Request) {
  const a = await requireAdmin(req);
  if ("err" in a) return a.err;
  const { db } = a;
  const [{ count: push, error: e1 }, { count: email, error: e2 }, { data: recent }] = await Promise.all([
    db.from("push_subscriptions").select("*", { count: "exact", head: true }),
    db.from("profiles").select("*", { count: "exact", head: true }).eq("updates_email", true),
    db.from("broadcasts").select("channel,title,push_sent,email_sent,created_at").order("created_at", { ascending: false }).limit(5),
  ]);
  return NextResponse.json(
    { push: push ?? 0, email: email ?? 0, pushReady: pushReady(), emailReady: emailReady(), recent: recent || [], setupNeeded: !!(e1 || e2) },
    { headers: noStore }
  );
}

// Only links to this site are allowed in updates.
function safeUrl(u: unknown): string {
  const s = String(u || "").trim();
  if (!s) return SITE + "/";
  if (s.startsWith("/") && !s.startsWith("//")) return SITE + s;
  if (s.startsWith("#")) return SITE + "/" + s;
  try {
    const x = new URL(s);
    if (x.origin === new URL(SITE).origin) return x.toString();
  } catch {}
  return SITE + "/";
}

export async function POST(req: Request) {
  const a = await requireAdmin(req);
  if ("err" in a) return a.err;
  const { db, email: adminEmail, userId } = a;
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400, headers: noStore });
  }
  const channel = b.channel === "push" || b.channel === "email" ? b.channel : "both";
  const title = String(b.title || "").trim().slice(0, 120);
  const body = String(b.body || "").trim().slice(0, 4000);
  const button = String(b.button || "Open Dabar").trim().slice(0, 40) || "Open Dabar";
  const url = safeUrl(b.url);
  const test = b.test === true;
  if (title.length < 3) return NextResponse.json({ error: "Add a title" }, { status: 400, headers: noStore });
  if (!body) return NextResponse.json({ error: "Add a message" }, { status: 400, headers: noStore });

  const out = { push: 0, pushFailed: 0, email: 0, emailFailed: 0, notes: [] as string[] };

  // ---- Push ----
  if (channel !== "email") {
    if (!pushReady()) out.notes.push("Push is not set up yet (VAPID keys missing in Vercel).");
    else {
      webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:hello@dabarstudybible.com", process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
      let q = db.from("push_subscriptions").select("endpoint,p256dh,auth,user_id");
      if (test) q = q.eq("user_id", userId);
      const { data: subs, error } = await q.limit(20000);
      if (error) out.notes.push("Could not read push subscriptions. Run supabase/updates.sql in Supabase.");
      const payload = JSON.stringify({ title, body: body.length > 180 ? body.slice(0, 177) + "…" : body, url });
      const gone: string[] = [];
      const list = subs || [];
      for (let i = 0; i < list.length; i += 50) {
        const res = await Promise.allSettled(
          list.slice(i, i + 50).map((s) =>
            webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24 * 3 })
          )
        );
        res.forEach((r, j) => {
          if (r.status === "fulfilled") out.push++;
          else {
            out.pushFailed++;
            const code = (r.reason as { statusCode?: number })?.statusCode;
            if (code === 404 || code === 410) gone.push(list[i + j].endpoint);
          }
        });
      }
      if (gone.length) await db.from("push_subscriptions").delete().in("endpoint", gone);
      if (test && !list.length) out.notes.push("Notifications aren't turned on for your account on any device yet. Turn them on in Profile on your phone first.");
    }
  }

  // ---- Email (Resend) ----
  if (channel !== "push") {
    if (!emailReady()) out.notes.push("Email is not set up yet (RESEND_API_KEY missing in Vercel).");
    else {
      let q = db.from("profiles").select("email,name,unsub_token").eq("updates_email", true);
      if (test) q = db.from("profiles").select("email,name,unsub_token").eq("id", userId);
      const { data: people, error } = await q.limit(20000);
      if (error) out.notes.push("Could not read the email list. Run supabase/updates.sql in Supabase.");
      const from = process.env.EMAIL_FROM || "Dabar Study Bible <hello@dabarstudybible.com>";
      const list = (people || []).filter((p) => p.email && /@/.test(p.email));
      for (let i = 0; i < list.length; i += 100) {
        const batch = list.slice(i, i + 100).map((p) => {
          const unsubUrl = `${SITE}/api/unsubscribe?t=${encodeURIComponent(p.unsub_token)}`;
          return {
            from,
            to: [p.email],
            reply_to: "hello@dabarstudybible.com",
            subject: test ? `[Test] ${title}` : title,
            html: updateEmailHtml({ name: p.name, title, body, url, button, unsubUrl }),
            text: updateEmailText({ name: p.name, title, body, url, unsubUrl }),
            headers: { "List-Unsubscribe": `<${unsubUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
          };
        });
        try {
          const r = await fetch("https://api.resend.com/emails/batch", {
            method: "POST",
            headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify(batch),
          });
          if (r.ok) out.email += batch.length;
          else {
            out.emailFailed += batch.length;
            const t = await r.text();
            console.error("broadcast: Resend refused a batch", r.status, t.slice(0, 300));
            out.notes.push(`Resend refused ${batch.length} email(s) (${r.status}). Check that the sending domain is verified and EMAIL_FROM uses it.`);
          }
        } catch (e) {
          out.emailFailed += batch.length;
          console.error("broadcast: email batch failed", e);
        }
        if (i + 100 < list.length) await new Promise((res) => setTimeout(res, 600)); // stay under Resend's rate limit
      }
    }
  }

  if (!test)
    await db.from("broadcasts").insert({ channel, title, body, url, push_sent: out.push, email_sent: out.email, sent_by: adminEmail });
  return NextResponse.json(out, { headers: noStore });
}
