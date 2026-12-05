"use client";

import { openPearlHere } from "@/components/ideas/idea-media-viewer";
import { Spinner } from "@/components/ui/spinner";
import { useFolders } from "@/hooks/use-folders";
import { useMentionLink } from "@/hooks/use-mention-link";
import { isPearlMention, mentionHref, type MentionTarget } from "@/lib/idea-mentions";
import { consumeReturningFocus } from "@/lib/media-viewer";
import type { MentionAttrs } from "@/lib/ideas-shared";
import { safeRemoteImgSrc } from "@/lib/safe-remote-img-url";
import { cn } from "@/lib/utils";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import type { MentionLink } from "@/lib/ideas-shared";
import { FileText, Globe, Image as ImageIcon, MusicNote, Video } from "reicon-react";

/** Marks the chip's own element (the extension's Enter on a selected chip clicks it). */
export const MENTION_CHIP_ATTR = "data-mention-chip";

// Items sit on the text's baseline, so the chip's baseline is its label's
// and it lines up with the words around it. An icon (favicon, spinner) has
// no text baseline: aligned on it, a link chip rode 2px high and grew its
// line, pushing the text down. Icons centre on their own instead.
const CHIP =
  "inline-flex max-w-[min(100%,24rem)] items-baseline gap-1 rounded bg-muted px-1 align-baseline leading-[inherit] select-none [&>img]:self-center [&>svg]:self-center";

/** How long the mouse rests on a chip before its preview card shows. */
const PREVIEW_DELAY_MS = 400;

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
 * viewer, on this page); a pasted URL still saving shows a spinner and the URL; a folder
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
    // An uploaded image or video opens right here, in the page's viewer.
    if (pearl && !newTab && openPearlHere(pearl)) return;
    const external = target.state === "link" ? target.newTab : fallbackUrl !== null;
    if (external || newTab) {
      if (external && !isHttpUrl(href)) return;
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(href);
  };

  const interactive = hrefOf(target) !== null || fallbackUrl !== null;
  // The preview card: the whole title (a long one is cut) and a link's
  // host, after the mouse rests on the chip. Touch shows none.
  const [preview, setPreview] = useState<DOMRect | null>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hidePreview = () => {
    clearTimeout(previewTimer.current);
    setPreview(null);
  };
  useEffect(() => () => clearTimeout(previewTimer.current), []);
  const details = chipDetails(target);
  const pearl =
    target.state === "link" && isPearlMention(target.link) ? target.link.id : null;

  // A pasted link that finishes saving while shown fades its favicon and
  // title in over the spinner and URL, instead of swapping in one frame.
  // Chips that mount already saved (a reload, a pick from the list) don't.
  const [wasPending, setWasPending] = useState(false);
  if (target.state === "pending" && !wasPending) setWasPending(true);
  const resolved = wasPending && target.state === "link";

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
        // Where the viewer hands focus back when it closes.
        data-pearl-button={pearl ?? undefined}
        // Focus coming back from the viewer: nothing here to hold back.
        onFocus={pearl ? () => void consumeReturningFocus() : undefined}
        onPointerEnter={(event) => {
          if (event.pointerType !== "mouse" || !details) return;
          const el = event.currentTarget;
          clearTimeout(previewTimer.current);
          previewTimer.current = setTimeout(
            () => setPreview(el.getBoundingClientRect()),
            PREVIEW_DELAY_MS,
          );
        }}
        onPointerLeave={hidePreview}
        onPointerDown={hidePreview}
        onClick={onClick}
        onKeyDown={onKeyDown}
        className={cn(
          CHIP,
          interactive
            ? // Pressed, it gives a little (none with reduced motion).
              "cursor-pointer outline-hidden focus-visible:ring-2 focus-visible:ring-ring transition-[scale] duration-150 ease-out-strong active:scale-[0.97] motion-reduce:active:scale-100"
            : "cursor-default",
          selected && "ring-2 ring-ring",
          (removed || target.state === "pending") && "text-muted-foreground",
        )}
      >
        <ChipBody attrs={attrs} target={target} removed={removed} resolved={resolved} />
      </span>
      {preview && details && (target.state === "folder" || target.state === "link") && (
        <ChipPreview rect={preview} target={target} details={details} />
      )}
    </NodeViewWrapper>
  );
}

type ChipDetails = { title: string; host: string | null };

/** The preview card's lines: a folder's name, or a link's title and host. */
function chipDetails(target: MentionTarget): ChipDetails | null {
  if (target.state === "folder") return { title: target.folder.name, host: null };
  if (target.state !== "link") return null;
  const { title, url, upload } = target.link;
  let host: string | null = null;
  if (!upload) {
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      host = null;
    }
  }
  return { title: title || url, host };
}

/**
 * A chip's preview card, above it: its icon, the whole title (two lines at
 * most) and a link's host. Decorative (`aria-hidden`): the chip's own text
 * and button already name it.
 */
function ChipPreview({
  rect,
  target,
  details,
}: {
  rect: DOMRect;
  target: Extract<MentionTarget, { state: "folder" | "link" }>;
  details: ChipDetails;
}) {
  return createPortal(
    <div
      aria-hidden
      data-cy="mention-preview"
      className="pointer-events-none fixed z-50 flex w-72 origin-bottom-left items-start gap-2.5 rounded-lg border bg-popover p-3 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95 duration-150 ease-out-strong motion-reduce:zoom-in-100"
      style={{
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 296)),
        bottom: window.innerHeight - rect.top + 8,
      }}
    >
      {target.state === "link" ? (
        <ChipLinkIcon link={target.link} className="mt-0.5" />
      ) : (
        <span>{target.folder.emoji}</span>
      )}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="line-clamp-2 text-sm leading-snug font-medium break-words">
          {details.title}
        </span>
        {details.host && <span className="text-xs text-muted-foreground">{details.host}</span>}
      </span>
    </div>,
    document.body,
  );
}

function hrefOf(target: MentionTarget): string | null {
  return target.state === "folder" || target.state === "link" ? target.href : null;
}

function ChipBody({
  attrs,
  target,
  removed,
  resolved,
}: {
  attrs: MentionAttrs;
  target: MentionTarget;
  removed: boolean;
  resolved: boolean;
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
          <ChipLinkIcon
            link={target.link}
            className={resolved ? RESOLVE_FADE : undefined}
          />
          <span className={cn("truncate", resolved && RESOLVE_FADE)}>
            {target.link.title || target.link.url}
          </span>
        </>
      );
    default:
      return <span className="truncate">{attrs.label}</span>;
  }
}

const RESOLVE_FADE = "animate-in fade-in-0 duration-150 ease-out-strong";

const CHIP_ICON = "size-4 shrink-0 text-muted-foreground";

/**
 * A link's icon in its chip, as its row draws it (`LinkIcon`): an image's
 * own preview, a kind's icon for video, audio and PDF, else the favicon.
 * An upload's favicon is Purl's own icon, never what it is.
 */
export function ChipLinkIcon({ link, className }: { link: MentionLink; className?: string }) {
  switch (link.contentType) {
    case "IMAGE":
      return (
        <ChipFavicon
          src={link.thumbnail ?? link.url}
          className={cn("object-cover", className)}
          fallback={ImageIcon}
        />
      );
    case "VIDEO":
      return <Video className={cn(CHIP_ICON, className)} aria-hidden />;
    case "AUDIO":
      return <MusicNote className={cn(CHIP_ICON, className)} aria-hidden />;
    case "PDF":
      return <FileText className={cn(CHIP_ICON, className)} aria-hidden />;
    default:
      return <ChipFavicon src={link.favicon} className={className} />;
  }
}

export function ChipFavicon({
  src,
  className,
  fallback: Fallback = Globe,
}: {
  src: string;
  className?: string;
  /** Drawn when the image is missing or fails. */
  fallback?: typeof Globe;
}) {
  const safe = safeRemoteImgSrc(src);
  const [failed, setFailed] = useState(false);
  if (!safe || failed) {
    return (
      <Fallback className={cn(CHIP_ICON, className)} aria-hidden />
    );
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
      className={cn("size-4 shrink-0 rounded-[3px] object-contain", className)}
      onError={() => setFailed(true)}
    />
  );
}
