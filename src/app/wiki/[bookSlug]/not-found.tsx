// The server sends the 404 status with an empty shell; the view itself is
// rendered in the browser (Next 16: the stream cannot catch notFound() in a
// boundary), so without JavaScript the page is blank, as for the app's own 404.
import { WikiNotFound } from "@/components/wiki/WikiNotFound";

// A page that does not exist in a book that does ([pageSlug]/layout.tsx calls
// notFound() before anything is streamed, so the status stays 404), shown
// inside the wiki's layout with a way back to the book.
export default function WikiPageNotFound(): React.ReactElement {
  return <WikiNotFound inBook />;
}
