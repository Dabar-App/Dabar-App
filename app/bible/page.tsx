import BibleReader from "@/components/BibleReader";

export const metadata = { title: "Bible · Dabar" };

export default function BiblePage() {
  // Opens on this week's reading-plan chapter.
  return <BibleReader initialBook="PRO" initialChapter={1} />;
}
