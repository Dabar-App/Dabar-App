// Lists the English Bibles your API.Bible key can access, so you can copy the NKJV/NIV IDs into .env.local.
// Usage: API_BIBLE_KEY=... npm run find-bibles   (or put API_BIBLE_KEY in .env.local)
import { readFileSync, existsSync } from "node:fs";

let key = process.env.API_BIBLE_KEY;
if (!key && existsSync(".env.local")) {
  const m = readFileSync(".env.local", "utf8").match(/^API_BIBLE_KEY=(.+)$/m);
  key = m?.[1]?.trim();
}
if (!key) {
  console.error("Set API_BIBLE_KEY first (environment variable or .env.local).");
  process.exit(1);
}

const res = await fetch("https://rest.api.bible/v1/bibles?language=eng", { headers: { "api-key": key } });
if (!res.ok) {
  console.error(`API.Bible responded ${res.status}. Check that your key is correct.`);
  process.exit(1);
}
const { data } = await res.json();
const wanted = /NKJV|NIV/i;
const rows = data
  .map((b) => ({ id: b.id, abbr: b.abbreviation, name: b.name }))
  .sort((a, b) => (wanted.test(b.abbr) ? 1 : 0) - (wanted.test(a.abbr) ? 1 : 0));
console.table(rows);
const hits = rows.filter((r) => wanted.test(r.abbr));
if (!hits.length) console.log("\nNKJV/NIV not listed: add them to your app in the API.Bible dashboard first.");
