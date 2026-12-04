import { IdeasList } from "@/components/ideas/ideas-list";
import { ideasEnabledFor } from "@/lib/ideas-access";
import { listIdeas } from "@/lib/ideas";
import { getSessionUser } from "@/lib/session";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Ideas" };

export default async function IdeasPage() {
  // The `(app)` layout already sent signed-out visitors to `/`.
  const user = await getSessionUser();
  if (!user || !ideasEnabledFor(user.id)) notFound();
  const ideas = await listIdeas(user.id);

  return (
    <div className="wrapper-private flex flex-1 flex-col pt-24 pb-36">
      <h1 className="sr-only">Ideas</h1>
      <IdeasList initialIdeas={ideas} />
    </div>
  );
}
