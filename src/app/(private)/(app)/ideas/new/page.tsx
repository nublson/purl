import { IdeaPage } from "@/components/ideas/idea-page";
import { ideasEnabledFor } from "@/lib/ideas-access";
import { getSessionUser } from "@/lib/session";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "New idea" };

export default async function NewIdeaPage({
  searchParams,
}: {
  searchParams: Promise<{ folder?: string | string[] }>;
}) {
  const user = await getSessionUser();
  if (!user || !ideasEnabledFor(user.id)) notFound();
  // Started from a folder page's New idea: filed there when it's created
  // (IdeaPage keeps it only if it's one of the user's folders).
  const { folder } = await searchParams;
  const folderId = typeof folder === "string" && folder ? folder : null;

  return (
    <div className="wrapper-private flex flex-1 flex-col pt-24 pb-36">
      {/* Nothing is saved until there's text; the first save moves the URL
          to /ideas/<id> without remounting this. */}
      <IdeaPage
        key={`new:${folderId ?? ""}`}
        ideaId={null}
        idea={null}
        links={[]}
        heading="New idea"
        folderId={folderId}
      />
    </div>
  );
}
