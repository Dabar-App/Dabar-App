import "server-only";

// Builds the branded update email. Every email carries a one-click unsubscribe link.
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function updateEmailHtml(o: { name?: string | null; title: string; body: string; url: string; button: string; unsubUrl: string }) {
  const hi = o.name ? `Hi ${esc(o.name)},` : "Hi friend,";
  const paras = o.body
    .split(/\n{2,}/)
    .map((p) => `<p style="font-size:16px;line-height:1.6;margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<div style="font-family:Georgia,'Times New Roman',serif;background:#F7F5EF;padding:32px 16px">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px 28px;color:#253D30">
    <p style="font-size:13px;letter-spacing:.18em;text-transform:uppercase;color:#6B7A6F;margin:0 0 18px">Dabar Study Bible</p>
    <p style="font-size:22px;font-weight:bold;line-height:1.3;margin:0 0 14px;color:#2F5240">${esc(o.title)}</p>
    <p style="font-size:18px;margin:0 0 14px">${hi}</p>
    ${paras}
    <p style="text-align:center;margin:24px 0 8px"><a href="${esc(o.url)}" style="display:inline-block;background:#2F5240;color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-weight:700;font-size:16px;padding:14px 26px;border-radius:12px">${esc(o.button)}</a></p>
    <p style="font-size:15px;line-height:1.6;margin:22px 0 0;color:#5B655E">Blessings,<br>The Dabar Team</p>
    <p style="font-size:14px;font-style:italic;margin:6px 0 0;color:#6B7A6F">Grow in His Word. Walk in His Wisdom.</p>
  </div>
  <p style="max-width:480px;margin:16px auto 0;font-family:Arial,sans-serif;font-size:12px;line-height:1.6;color:#8A938C;text-align:center">You're getting this because you signed up for Dabar Study Bible.<br><a href="${esc(o.unsubUrl)}" style="color:#6B7A6F">Stop update emails</a> · You can also change this in Profile.</p>
</div>`;
}

export function updateEmailText(o: { name?: string | null; title: string; body: string; url: string; unsubUrl: string }) {
  return `${o.title}\n\n${o.name ? `Hi ${o.name},` : "Hi friend,"}\n\n${o.body}\n\n${o.url}\n\nBlessings,\nThe Dabar Team\n\nStop update emails: ${o.unsubUrl}`;
}
