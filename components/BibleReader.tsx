"use client";

import { useEffect, useState } from "react";
import { BOOKS, adjacentChapter, bookById } from "@/lib/bible/books";
import { trackFumsView } from "@/lib/bible/fums";
import {
  DEFAULT_VERSION,
  VERSIONS,
  isVersion,
  type ChapterResponse,
  type VersionKey,
} from "@/lib/bible/versions";

type Props = { initialBook?: string; initialChapter?: number };
type State =
  | { status: "loading" }
  | { status: "ready"; data: ChapterResponse }
  | { status: "error"; message: string };

const VERSION_KEY = "wt.bibleVersion";

export default function BibleReader({ initialBook = "PRO", initialChapter = 1 }: Props) {
  const [version, setVersion] = useState<VersionKey>(DEFAULT_VERSION);
  const [bookId, setBookId] = useState(initialBook);
  const [chapter, setChapter] = useState(initialChapter);
  const [state, setState] = useState<State>({ status: "loading" });
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [reload, setReload] = useState(0);
  const book = bookById(bookId)!;

  // Remember the reader's translation on this device.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(VERSION_KEY);
      if (saved && isVersion(saved)) setVersion(saved);
    } catch {}
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    setSelected(new Set());
    fetch(`/api/bible/${version}/${bookId}.${chapter}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error ?? "Couldn't load this chapter right now");
        return body as ChapterResponse;
      })
      .then((data) => {
        setState({ status: "ready", data });
        trackFumsView(data.fumsToken);
        window.scrollTo({ top: 0 });
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setState({ status: "error", message: e.message });
      });
    return () => ctrl.abort();
  }, [version, bookId, chapter, reload]);

  const go = (dir: -1 | 1) => {
    const next = adjacentChapter(bookId, chapter, dir);
    if (next) {
      setBookId(next.bookId);
      setChapter(next.chapter);
    }
  };

  const chooseVersion = (v: VersionKey) => {
    setVersion(v);
    try {
      localStorage.setItem(VERSION_KEY, v);
    } catch {}
  };

  const toggleVerse = (n: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  return (
    <div className="reader">
      <div className="reader-bar">
        <label className="sr-only" htmlFor="book">Book</label>
        <select
          id="book"
          value={bookId}
          onChange={(e) => {
            setBookId(e.target.value);
            setChapter(1);
          }}
        >
          {BOOKS.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="chapter">Chapter</label>
        <select id="chapter" value={chapter} onChange={(e) => setChapter(Number(e.target.value))}>
          {Array.from({ length: book.chapters }, (_, i) => (
            <option key={i + 1} value={i + 1}>{i + 1}</option>
          ))}
        </select>
        <div className="seg" role="tablist" aria-label="Translation">
          {(Object.keys(VERSIONS) as VersionKey[]).map((v) => (
            <button key={v} role="tab" aria-selected={version === v} onClick={() => chooseVersion(v)}>
              {VERSIONS[v].abbr}
            </button>
          ))}
        </div>
      </div>

      <article className="reader-text" aria-busy={state.status === "loading"}>
        <h1>
          {book.name} {chapter}
        </h1>
        <p className="reader-trn">{VERSIONS[version].name}</p>

        {state.status === "loading" && <p className="reader-muted">Opening {book.name} {chapter}…</p>}

        {state.status === "error" && (
          <p className="reader-muted" role="alert">
            {state.message}.{" "}
            <button className="linklike" onClick={() => setReload((x) => x + 1)}>Try again</button>
          </p>
        )}

        {state.status === "ready" && (
          <>
            <p>
              {state.data.verses.map((v) => (
                <span
                  key={v.n}
                  className={selected.has(v.n) ? "verse selected" : "verse"}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected.has(v.n)}
                  onClick={() => toggleVerse(v.n)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleVerse(v.n);
                    }
                  }}
                >
                  <sup>{v.n}</sup>
                  {v.text}{" "}
                </span>
              ))}
            </p>
            {/* Required attribution: the translation's copyright notice and a link to API.Bible. */}
            <footer className="reader-copyright">
              <p>{state.data.copyright}</p>
              <p>
                Scripture provided by <a href="https://api.bible" target="_blank" rel="noopener">API.Bible</a>.
              </p>
            </footer>
          </>
        )}
      </article>

      <nav className="reader-nav" aria-label="Chapters">
        <button onClick={() => go(-1)} disabled={bookId === "GEN" && chapter === 1}>← Previous</button>
        <button onClick={() => go(1)} disabled={bookId === "REV" && chapter === 22}>Next →</button>
      </nav>
    </div>
  );
}
