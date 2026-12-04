"use client";

import { IdeaRowMenu } from "@/components/ideas/idea-row-menu";
import { Typography } from "@/components/typography";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useReturnRefresh } from "@/hooks/use-return-refresh";
import { LINK_DELETE_FADE_MS } from "@/lib/pending-link-deletes";
import { ideaPath } from "@/lib/ideas-path";
import type { IdeaSummary } from "@/lib/ideas-shared";
import { cn } from "@/lib/utils";
import { formatEditedAgo } from "@/utils/formatter";
import Link from "next/link";
import * as React from "react";
import { Lightbulb, Plus } from "reicon-react";

const NOW_TICK_MS = 60_000;

function NewIdeaButton() {
  return (
    <Button asChild variant="outline" size="sm">
      <Link href="/ideas/new" data-new-idea="">
        <Plus data-icon="inline-start" />
        New idea
      </Link>
    </Button>
  );
}

/**
 * The ideas list: most recently edited first, each row its title (or
 * "Untitled idea") and when it was last edited, with a `⋯` menu to delete
 * it. Coming back after a while refetches the list.
 */
export function IdeasList({ initialIdeas }: { initialIdeas: IdeaSummary[] }) {
  const [ideas, setIdeas] = React.useState(initialIdeas);
  // "Edited 2h ago" moves on while the page is open.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), NOW_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  useReturnRefresh(() => {
    setNow(Date.now());
    void (async () => {
      try {
        const res = await fetch("/api/ideas", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { ideas?: IdeaSummary[] };
        if (Array.isArray(data.ideas)) setIdeas(data.ideas);
      } catch {
        // Offline: keep what's shown.
      }
    })();
  });

  // After a delete the row's menu button is gone with it: focus moves to
  // the row that took its place (or the one before, if it was last), or to
  // "New idea" once the list is empty.
  const focusIndexAfterDelete = React.useRef<number | null>(null);
  // A deleted row first fades out to the left, like a deleted link's row,
  // then leaves the list.
  const [leaving, setLeaving] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const leaveTimers = React.useRef(new Set<ReturnType<typeof setTimeout>>());
  React.useEffect(() => {
    const timers = leaveTimers.current;
    return () => timers.forEach(clearTimeout);
  }, []);
  const onDeleted = (id: string) => {
    setLeaving((current) => new Set(current).add(id));
    const timer = setTimeout(() => {
      leaveTimers.current.delete(timer);
      setIdeas((current) => {
        focusIndexAfterDelete.current = current.findIndex((idea) => idea.id === id);
        return current.filter((idea) => idea.id !== id);
      });
      setLeaving((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }, LINK_DELETE_FADE_MS);
    leaveTimers.current.add(timer);
  };
  React.useEffect(() => {
    const index = focusIndexAfterDelete.current;
    if (index === null) return;
    focusIndexAfterDelete.current = null;
    // A task later: the closing dialog first hands focus back to its
    // (now removed) trigger, which lands on <body>.
    const timer = setTimeout(() => {
      const links = document.querySelectorAll<HTMLElement>("[data-idea-link]");
      const target =
        links[Math.min(Math.max(index, 0), links.length - 1)] ??
        document.querySelector<HTMLElement>("[data-new-idea]");
      target?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [ideas]);

  if (ideas.length === 0) {
    return (
      <Empty data-cy="ideas-empty">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Lightbulb />
          </EmptyMedia>
          <EmptyTitle>No ideas yet.</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <NewIdeaButton />
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex">
        <NewIdeaButton />
      </div>
      <ul className="flex flex-col" aria-label="Ideas">
        {ideas.map((idea) => (
          <IdeaRow
            key={idea.id}
            idea={idea}
            now={now}
            leaving={leaving.has(idea.id)}
            onDeleted={onDeleted}
          />
        ))}
      </ul>
    </div>
  );
}

function IdeaRow({
  idea,
  now,
  leaving,
  onDeleted,
}: {
  idea: IdeaSummary;
  now: number;
  leaving: boolean;
  onDeleted: (id: string) => void;
}) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  return (
    <li
      data-cy="idea-row"
      className={cn(
        "group/idea relative flex min-h-14 items-center rounded-lg md:min-h-12",
        "hover:bg-accent/40 has-focus-visible:bg-accent/40",
        menuOpen && "bg-accent/40",
        // Out to the left like a deleted link's row (a fade only with
        // reduced motion), held at its end until the row leaves the list.
        leaving &&
          "pointer-events-none animate-out fade-out-0 slide-out-to-left-2 fill-mode-forwards duration-200 ease-out-strong motion-reduce:[--tw-exit-translate-x:0]",
      )}
      inert={leaving}
    >
      {/* The whole row opens the idea; the menu floats over its end. */}
      <Link
        href={ideaPath(idea.id)}
        data-idea-link=""
        className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-lg px-3 py-2 pe-12 outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <Typography
          component="span"
          className="truncate text-base leading-6 font-medium text-foreground md:text-sm md:leading-5"
        >
          {idea.title ?? "Untitled idea"}
        </Typography>
        <Typography
          component="span"
          size="mini"
          className="truncate text-muted-foreground"
          suppressHydrationWarning
        >
          {formatEditedAgo(idea.updatedAt, now)}
        </Typography>
      </Link>
      <div
        className={cn(
          "absolute end-2 top-1/2 -translate-y-1/2",
          "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/idea:opacity-100 [@media(hover:hover)]:group-has-focus-visible/idea:opacity-100",
          menuOpen && "[@media(hover:hover)]:opacity-100",
        )}
      >
        <IdeaRowMenu idea={idea} onDeleted={onDeleted} onOpenChange={setMenuOpen} />
      </div>
    </li>
  );
}
