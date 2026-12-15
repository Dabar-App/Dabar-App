import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// /api/unsubscribe?t=<token>: the link at the bottom of every update email.
// GET shows a small page and turns update emails off. POST is the "one-click" unsubscribe
// that Gmail and Apple Mail use from their own Unsubscribe button.
export const dynamic = "force-dynamic";

async function turnOff(token: string | null) {
  if (!token || !/^[a-f0-9]{16,64}$/i.test(token)) return false;
  try {
    const { data, error } = await supabaseAdmin().from("profiles").update({ updates_email: false }).eq("unsub_token", token).select("id");
    return !error && !!data && data.length > 0;
  } catch {
    return false;
  }
}

const page = (ok: boolean) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dabar Study Bible</title></head>
<body style="margin:0;font-family:Georgia,'Times New Roman',serif;background:#F7F5EF;color:#253D30">
<div style="max-width:460px;margin:60px auto;background:#fff;border-radius:16px;padding:32px 28px;text-align:center">
<p style="font-size:13px;letter-spacing:.18em;text-transform:uppercase;color:#6B7A6F;margin:0 0 16px">Dabar Study Bible</p>
<h1 style="font-size:24px;margin:0 0 12px">${ok ? "You won't get update emails anymore" : "That link didn't work"}</h1>
<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#5B655E">${ok ? "Sign-in emails still arrive when you ask for them. You can turn updates back on any time in Profile." : "It may be old. You can turn update emails off in Dabar, in Profile."}</p>
<p style="margin-top:22px"><a href="/" style="display:inline-block;background:#2F5240;color:#fff;text-decoration:none;font-family:Arial,sans-serif;font-weight:700;padding:12px 22px;border-radius:12px">Open Dabar</a></p>
</div></body></html>`;

export async function GET(req: Request) {
  const ok = await turnOff(new URL(req.url).searchParams.get("t"));
  return new NextResponse(page(ok), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
export async function POST(req: Request) {
  const ok = await turnOff(new URL(req.url).searchParams.get("t"));
  return NextResponse.json({ ok }, { headers: { "Cache-Control": "no-store" } });
}
