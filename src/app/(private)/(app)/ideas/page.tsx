import { ideasEnabledFor } from "@/lib/ideas-access";
import { getSessionUser } from "@/lib/session";
import { notFound, redirect } from "next/navigation";

/**
 * Ideas live in Home's list with links now: the old list page sends you
 * there. With Ideas off it doesn't exist, as before.
 */
export default async function IdeasPage() {
  // The `(app)` layout already sent signed-out visitors to `/`.
  const user = await getSessionUser();
  if (!user || !ideasEnabledFor(user.id)) notFound();
  redirect("/home");
}
