// SERVER ONLY. Talks to API.Bible with the secret key. Never import this from a client component.
import type { ChapterResponse, Verse, VersionKey } from "./versions";

const BASE = "https://rest.api.bible/v1";

const BIBLE_ID_ENV: Record<VersionKey, string> = {
  nkjv: "API_BIBLE_ID_NKJV",
  niv: "API_BIBLE_ID_NIV",
};

export class BibleConfigError extends Error {}
export class BibleUpstreamError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/**
 * Splits API.Bible plain-text chapter content ("[1] In the beginning... [2] ...") into verses.
 * Tolerant of extra whitespace and paragraph breaks.
 */
export function parseVerses(content: string): Verse[] {
  const parts = content.split(/\[(\d+)\]/);
  const verses: Verse[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const n = Number(parts[i]);
    const text = (parts[i + 1] ?? "").replace(/\s+/g, " ").trim();
    if (Number.isFinite(n) && text) verses.push({ n, text });
  }
  return verses;
}

export async function getChapter(version: VersionKey, chapterId: string): Promise<ChapterResponse> {
  const key = process.env.API_BIBLE_KEY;
  const bibleId = process.env[BIBLE_ID_ENV[version]];
  if (!key || !bibleId) {
    throw new BibleConfigError(`Missing API_BIBLE_KEY or ${BIBLE_ID_ENV[version]}`);
  }

  const params = new URLSearchParams({
    "content-type": "text",
    "include-verse-numbers": "true",
    "include-titles": "false",
    "include-notes": "false",
    "include-chapter-numbers": "false",
  });

  // cache: "no-store" keeps us inside API.Bible's caching guidance (no long-term
  // server-side storage of large runs of copyrighted text). Each chapter view = 1 API call.
  const res = await fetch(`${BASE}/bibles/${bibleId}/chapters/${chapterId}?${params}`, {
    headers: { "api-key": key },
    cache: "no-store",
  });

  if (!res.ok) {
    throw new BibleUpstreamError(`API.Bible responded ${res.status}`, res.status);
  }

  const json = await res.json();
  return {
    version,
    reference: json?.data?.reference ?? chapterId,
    verses: parseVerses(String(json?.data?.content ?? "")),
    copyright: String(json?.data?.copyright ?? ""),
    fumsToken: json?.meta?.fumsToken ?? null,
  };
}
