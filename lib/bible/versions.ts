// Translations offered in Dabar. Safe to import on the client (no secrets here).
export const VERSIONS = {
  nkjv: { abbr: "NKJV", name: "New King James Version" },
  niv: { abbr: "NIV", name: "New International Version" },
} as const;

export type VersionKey = keyof typeof VERSIONS;
export const DEFAULT_VERSION: VersionKey = "nkjv";
export const isVersion = (v: string): v is VersionKey => v in VERSIONS;

export type Verse = { n: number; text: string };
export type ChapterResponse = {
  version: VersionKey;
  reference: string;
  verses: Verse[];
  copyright: string;
  fumsToken: string | null;
};
