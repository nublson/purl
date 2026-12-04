import { IdeaPage } from "@/components/ideas/idea-page";
import { ideasEnabledFor } from "@/lib/ideas-access";
import { getSessionUser } from "@/lib/session";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "New idea" };

export default async function NewIdeaPage() {
  const user = await getSessionUser();
  if (!user || !ideasEnabledFor(user.id)) notFound();

  return (
    <div className="wrapper-private flex flex-1 flex-col pt-24 pb-36">
      {/* Nothing is saved until there's text; the first save moves the URL
          to /ideas/<id> without remounting this. */}
      <IdeaPage
        key="new"
        ideaId={null}
        idea={null}
        links={[]}
        heading="New idea"
      />
    </div>
  );
}
