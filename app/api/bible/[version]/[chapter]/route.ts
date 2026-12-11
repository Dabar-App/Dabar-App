import { NextResponse } from "next/server";
import { BibleConfigError, BibleUpstreamError, getChapter } from "@/lib/bible/apiBible";
import { BOOK_IDS, bookById } from "@/lib/bible/books";
import { isVersion } from "@/lib/bible/versions";

// GET /api/bible/nkjv/PRO.1
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ version: string; chapter: string }> },
) {
  const { version, chapter } = await params;

  if (!isVersion(version)) {
    return NextResponse.json({ error: "Unknown translation" }, { status: 404 });
  }

  const m = /^([1-3A-Z]{3})\.(\d{1,3})$/.exec(chapter);
  const book = m ? bookById(m[1]) : undefined;
  if (!m || !BOOK_IDS.has(m[1]) || !book || Number(m[2]) < 1 || Number(m[2]) > book.chapters) {
    return NextResponse.json({ error: "Unknown chapter" }, { status: 404 });
  }

  try {
    const data = await getChapter(version, chapter);
    return NextResponse.json(data, {
      // One chapter, cached only in the reader's own browser for an hour.
      headers: { "Cache-Control": "private, max-age=3600" },
    });
  } catch (err) {
    if (err instanceof BibleConfigError) {
      console.error(err.message);
      return NextResponse.json({ error: "Bible translation is not configured yet" }, { status: 503 });
    }
    if (err instanceof BibleUpstreamError) {
      const status = err.status === 429 ? 429 : 502;
      return NextResponse.json({ error: "Couldn't load this chapter right now" }, { status });
    }
    console.error(err);
    return NextResponse.json({ error: "Unexpected error" }, { status: 500 });
  }
}
