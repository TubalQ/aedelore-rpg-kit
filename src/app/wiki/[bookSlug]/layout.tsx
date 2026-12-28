import { notFound } from "next/navigation";
import { loadWikiBook } from "@/lib/wiki/address";

type Props = { children: React.ReactNode; params: Promise<{ bookSlug: string }> };

// A book that does not exist is a 404 before anything is sent: the wiki has
// no loading views, so the status is still open here.
export default async function WikiBookLayout({ children, params }: Props) {
  const { bookSlug } = await params;
  if (!(await loadWikiBook(bookSlug))) notFound();
  return children;
}
