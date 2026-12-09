import { redirect } from "next/navigation";

/**
 * Unknown paths (old bookmarks of the legacy system, mistyped links) go to
 * the home page, which leads to the login, instead of a bare 404.
 */
export default function NotFound() {
  redirect("/");
}
