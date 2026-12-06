import { IdeaPage } from "@/components/ideas/idea-page";
import { ideasEnabledFor } from "@/lib/ideas-access";
import { getIdea, ideaMentionLinks } from "@/lib/ideas";
import { ideaHeading } from "@/lib/ideas-path";
import { getSessionUser } from "@/lib/session";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

type IdeaPageParams = { id: string };

// `generateMetadata` and the page look up the same idea: one query.
const getIdeaForRequest = cache(async (id: string) => {
  const user = await getSessionUser();
  if (!user || !ideasEnabledFor(user.id)) return null;
  const idea = await getIdea(user.id, id);
  return idea ? { userId: user.id, idea } : null;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<IdeaPageParams>;
}): Promise<Metadata> {
  const { id } = await params;
  const found = await getIdeaForRequest(id);
  return { title: ideaHeading(found?.idea.title ?? null) };
}

export default async function IdeaByIdPage({
  params,
}: {
  params: Promise<IdeaPageParams>;
}) {
  const { id } = await params;
  const found = await getIdeaForRequest(id);
  if (!found) notFound();
  const { userId, idea } = found;
  const links = await ideaMentionLinks(userId, idea.content);

  return (
    <div className="wrapper-private flex flex-1 flex-col pt-24 pb-36">
      <IdeaPage
        key={idea.id}
        ideaId={idea.id}
        idea={{ content: idea.content, title: idea.title, updatedAt: idea.updatedAt }}
        links={links}
        heading={ideaHeading(idea.title)}
        folderId={idea.folderId}
      />
    </div>
  );
}
