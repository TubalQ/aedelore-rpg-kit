import { join } from "node:path";

/** The uploads tree under the app (public/uploads, a bind mount in the container). */
export function uploadsDir(): string {
  return join(process.cwd(), "public", "uploads");
}
