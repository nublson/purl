"use client";

import { Spinner } from "@/components/ui/spinner";
import { useFolders } from "@/hooks/use-folders";
import { useMentionLink } from "@/hooks/use-mention-link";
import { mentionHref, type MentionTarget } from "@/lib/idea-mentions";
import type { MentionAttrs } from "@/lib/ideas-shared";
import { safeRemoteImgSrc } from "@/lib/safe-remote-img-url";
import { cn } from "@/lib/utils";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { useRouter } from "next/navigation";
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { Globe } from "reicon-react";

/** Marks the chip's own element (the extension's Enter on a selected chip clicks it). */
export const MENTION_CHIP_ATTR = "data-mention-chip";

const CHIP =
  "inline-flex max-w-[min(100%,24rem)] items-center gap-1 rounded bg-muted px-1 align-baseline leading-[inherit] select-none";

function isHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * A mention in an idea: an inline, non-editable button. A folder shows its
 * emoji and current name and opens its page; a link shows its favicon and
 * title and opens in a new tab (an uploaded image or video opens the media
 * viewer); a pasted URL still saving shows a spinner and the URL; a folder
 * or link that's gone reads "Removed", muted, and does nothing.
 */
export function MentionChip({ node, selected }: ReactNodeViewProps) {
  const attrs = node.attrs as MentionAttrs;
  const router = useRouter();
  const { folders, isLoading: foldersLoading } = useFolders();
  const linkEntry = useMentionLink(attrs.kind === "link" ? attrs.id : null);

  const links =
    linkEntry && linkEntry !== "error" ? [linkEntry] : [];
  const target = mentionHref(attrs, folders, links);

  // Removed: the folder list is in and lacks the id, or the link lookup
  // answered 404. Still loading or a failed lookup keeps the label.
  const removed =
    target.state === "unknown" &&
    (attrs.kind === "folder" ? !foldersLoading : linkEntry === null);
  // A failed lookup still opens the URL the chip was saved with.
  const fallbackUrl =
    target.state === "unknown" && linkEntry === "error" && attrs.url && isHttpUrl(attrs.url)
      ? attrs.url
      : null;

  const open = (newTab: boolean) => {
    const href = hrefOf(target) ?? fallbackUrl;
    if (!href) return;
    const external = target.state === "link" ? target.newTab : fallbackUrl !== null;
    if (external || newTab) {
      if (external && !isHttpUrl(href)) return;
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(href);
  };

  const interactive = hrefOf(target) !== null || fallbackUrl !== null;

  const onClick = (event: MouseEvent) => {
    event.preventDefault();
    if (!interactive) return;
    open(event.metaKey || event.ctrlKey);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (interactive) open(false);
  };

  return (
    <NodeViewWrapper as="span" className="mention-chip">
      <span
        {...{ [MENTION_CHIP_ATTR]: "" }}
        // A removed chip stays a (disabled) button with no tab stop, so
        // assistive tech reads it; a pending or loading one is plain text.
        role={interactive || removed ? "button" : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-disabled={removed ? "true" : undefined}
        contentEditable={false}
        onClick={onClick}
        onKeyDown={onKeyDown}
        className={cn(
          CHIP,
          interactive
            ? "cursor-pointer outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            : "cursor-default",
          selected && "ring-2 ring-ring",
          (removed || target.state === "pending") && "text-muted-foreground",
        )}
      >
        <ChipBody attrs={attrs} target={target} removed={removed} />
      </span>
    </NodeViewWrapper>
  );
}

function hrefOf(target: MentionTarget): string | null {
  return target.state === "folder" || target.state === "link" ? target.href : null;
}

function ChipBody({
  attrs,
  target,
  removed,
}: {
  attrs: MentionAttrs;
  target: MentionTarget;
  removed: boolean;
}) {
  if (removed) return <span>Removed</span>;
  switch (target.state) {
    case "pending":
      return (
        <>
          <Spinner
            className="size-3.5"
            aria-label={target.url ? "Saving link" : "Uploading file"}
          />
          <span className="truncate">{target.url ?? attrs.label}</span>
        </>
      );
    case "folder":
      return (
        <>
          <span aria-hidden>{target.folder.emoji}</span>
          <span className="truncate">{target.folder.name}</span>
        </>
      );
    case "link":
      return (
        <>
          <ChipFavicon src={target.link.favicon} />
          <span className="truncate">{target.link.title || target.link.url}</span>
        </>
      );
    default:
      return <span className="truncate">{attrs.label}</span>;
  }
}

export function ChipFavicon({ src }: { src: string }) {
  const safe = safeRemoteImgSrc(src);
  const [failed, setFailed] = useState(false);
  if (!safe || failed) {
    return <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- user-controlled favicon URLs; avoid next/image optimizer SSRF
    <img
      src={safe}
      alt=""
      width={16}
      height={16}
      referrerPolicy="no-referrer"
      decoding="async"
      className="size-4 shrink-0 rounded-[3px] object-contain"
      onError={() => setFailed(true)}
    />
  );
}
