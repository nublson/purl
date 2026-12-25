"use client";

import { useLiveCards } from "@/hooks/use-live-cards";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { usePlayVideos } from "@/contexts/link-view-context";
import { cardAspectRatio } from "@/lib/link-kind";
import { useIsMediaOpen } from "@/lib/media-viewer";
import { rememberedMediaRatio, rememberMediaRatio } from "@/lib/media-ratios";
import { safeRemoteImgSrc } from "@/lib/safe-remote-img-url";
import { cn } from "@/lib/utils";
import { formatDuration } from "@/utils/format-duration";
import { MediaAnchor } from "./media-face-anchor";
import type { Link } from "@/utils/links";
import { Image as ImageIcon, Video } from "reicon-react";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";

type FaceProps = {
  link: Link;
  /** Overrides the box (the hover preview's corners and height). */
  className?: string;
  /** Drawn over the media's bottom-left corner (the owner's folder badge). */
  badge?: ReactNode;
};

/** The ratio the media reports once loaded, clamped like a known one. */
function naturalRatio(width: number, height: number): string {
  return cardAspectRatio({ width, height });
}

/** The folder badge's corner over a face: an 8px inset, like a favicon's. */
function FaceBadge({ badge }: { badge: ReactNode }) {
  if (!badge) return null;
  // The badge hangs 4px off its box's bottom-end corner.
  return <span className="pointer-events-none absolute bottom-3 left-3 size-1">{badge}</span>;
}

/**
 * An image pearl: the preview (`thumbnail`), else the file itself, full-bleed
 * at its own ratio. A media link of unknown size starts at 16:10 and takes
 * the image's ratio once it loads. A failed image shows the Reicon `Image`
 * icon on `bg-muted` at the face's ratio, never a broken image.
 */
export function ImageFace({
  link,
  eager = false,
  className,
  badge,
  anchored = false,
}: FaceProps & {
  eager?: boolean;
  /**
   * The media viewer opens from this face (the owner's grid): its box is
   * the viewer's morph anchor (`MediaAnchor`).
   */
  anchored?: boolean;
}) {
  const src = safeRemoteImgSrc(link.thumbnail ?? link.url);
  if (!src) {
    return (
      <AnchorIf link={link} anchored={anchored}>
        <ImageFallback ratio={cardAspectRatio(link)} className={className} badge={badge} />
      </AnchorIf>
    );
  }
  return (
    <ImageFaceImg
      key={src}
      link={link}
      src={src}
      eager={eager}
      className={className}
      badge={badge}
      anchored={anchored}
    />
  );
}

/** Wraps a face's box in `MediaAnchor` when the viewer opens from it. */
export function AnchorIf({
  link,
  anchored,
  children,
}: {
  link: Link;
  anchored: boolean;
  children: ReactNode;
}) {
  return anchored ? (
    <MediaAnchor link={link}>{children}</MediaAnchor>
  ) : (
    children
  );
}

function ImageFaceImg({
  link,
  src,
  eager,
  className,
  badge,
  anchored,
}: FaceProps & { src: string; eager: boolean; anchored: boolean }) {
  const known = Boolean(link.width && link.height);
  // "unknown" until the image is seen: drawn as is, so the server's HTML
  // shows an image the browser already has. Only one still on its way
  // ("loading") is hidden and fades in once it lands; an image that's
  // already there (a cached one, a remount) appears at once.
  const [state, setState] = useState<"unknown" | "loading" | "loaded" | "failed">(
    "unknown",
  );
  const [natural, setNatural] = useState(() => (known ? null : rememberedMediaRatio(src)));

  const settle = (img: HTMLImageElement) => {
    if (img.naturalWidth > 0) {
      setState("loaded");
      if (!known) {
        const ratio = naturalRatio(img.naturalWidth, img.naturalHeight);
        rememberMediaRatio(src, ratio);
        setNatural(ratio);
      }
    } else {
      setState("failed");
    }
  };

  // A server-rendered image can finish (or fail) before React hydrates and
  // attaches onLoad / onError: read where it ended up.
  const ref = (img: HTMLImageElement | null) => {
    if (!img || state !== "unknown") return;
    if (img.complete) settle(img);
    else setState("loading");
  };

  if (state === "failed") {
    return (
      <AnchorIf link={link} anchored={anchored}>
        <ImageFallback
          ratio={natural ?? cardAspectRatio(link)}
          className={className}
          badge={badge}
        />
      </AnchorIf>
    );
  }

  return (
    <AnchorIf link={link} anchored={anchored}>
      <div
        data-face="image"
        className={cn(
          "relative w-full overflow-hidden",
          (state === "unknown" || state === "loading") && "bg-muted",
          className,
        )}
        style={{ aspectRatio: natural ?? cardAspectRatio(link) }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- user-controlled media URLs; avoid next/image optimizer SSRF */}
        <img
          ref={ref}
          src={src}
          alt=""
          width={link.width ?? undefined}
          height={link.height ?? undefined}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="strict-origin-when-cross-origin"
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity duration-150 ease-out-strong",
            state === "loading" ? "opacity-0" : "opacity-100",
          )}
          onLoad={(event) => settle(event.currentTarget)}
          onError={() => setState("failed")}
        />
        <FaceBadge badge={badge} />
      </div>
    </AnchorIf>
  );
}

/**
 * A video pearl: the file, muted and looping, full-bleed at its ratio, with
 * the poster (`thumbnail`) until it plays. It plays while it holds one of the
 * page's live slots (`useLiveCards`: in view, a few at a time); under reduced
 * motion, or with "Play videos" off in the user menu, it stays on its poster
 * and plays only while hovered. The length sits in a pill in the
 * bottom-right corner. While its pearl is open in the media viewer (which
 * plays it with sound), the loop pauses.
 */
export function VideoFace({
  link,
  className,
  badge,
  anchored = false,
}: FaceProps & {
  /** The media viewer opens from this face (the owner's grid). */
  anchored?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const inViewer = useIsMediaOpen(link.id);
  // The account's "Play videos" (off: play on hover only, like reduced motion).
  const playVideos = usePlayVideos();
  const [hovering, setHovering] = useState(false);
  const [failed, setFailed] = useState(false);
  const known = Boolean(link.width && link.height);
  const src = safeRemoteImgSrc(link.url);
  const [natural, setNatural] = useState(() => (known ? null : rememberedMediaRatio(src)));
  const poster = link.thumbnail ? safeRemoteImgSrc(link.thumbnail) : null;

  const wanted = Boolean(src) && !failed && ((playVideos && !reducedMotion) || hovering);
  const live = useLiveCards(boxRef, wanted && !inViewer);

  // React sets `muted` as a property only; `defaultMuted` also writes the
  // attribute, which some browsers check before letting a video autoplay.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.defaultMuted = true;
    video.muted = true;
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (live) {
      // Rejected when the browser refuses or the file can't play: it keeps
      // its poster.
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [live]);

  // Hover is the card's (its content doesn't take pointer events in the
  // owner's grid), else the face's own (the hover preview).
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const target = box.closest<HTMLElement>('[data-cy="link-card"]') ?? box;
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== "touch") setHovering(true);
    };
    const leave = () => setHovering(false);
    target.addEventListener("pointerenter", enter);
    target.addEventListener("pointerleave", leave);
    return () => {
      target.removeEventListener("pointerenter", enter);
      target.removeEventListener("pointerleave", leave);
    };
  }, []);

  function onLoadedMetadata(event: SyntheticEvent<HTMLVideoElement>) {
    const video = event.currentTarget;
    if (!known && video.videoWidth > 0 && video.videoHeight > 0) {
      const ratio = naturalRatio(video.videoWidth, video.videoHeight);
      if (src) rememberMediaRatio(src, ratio);
      setNatural(ratio);
    }
  }

  return (
    <AnchorIf link={link} anchored={anchored}>
      <div
        ref={boxRef}
        data-face="video"
        className={cn("relative w-full overflow-hidden bg-muted", className)}
        style={{ aspectRatio: natural ?? cardAspectRatio(link) }}
      >
        {src ? (
          <video
            ref={videoRef}
            src={src}
            poster={poster ?? undefined}
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden
            tabIndex={-1}
            className="absolute inset-0 size-full object-cover"
            onLoadedMetadata={onLoadedMetadata}
            onError={() => setFailed(true)}
          />
        ) : null}
        {/* Nothing to show (no file, or it failed, and no poster): the kind's
            icon on the tint. */}
        {!src || (failed && !poster) ? (
          <span className="absolute inset-0 flex items-center justify-center bg-muted">
            <Video className="size-10 text-muted-foreground" aria-hidden />
          </span>
        ) : null}
        {link.duration != null ? (
          <span
            aria-hidden
            // 6px in from the card's 8px corners, so its 2px radius is concentric.
            className="pointer-events-none absolute right-1.5 bottom-1.5 rounded-[2px] bg-black/60 px-1.5 py-0.5 text-xs leading-4 font-medium text-white tabular-nums backdrop-blur-sm">
            {formatDuration(link.duration)}
          </span>
        ) : null}
        <FaceBadge badge={badge} />
      </div>
    </AnchorIf>
  );
}

/**
 * An image that can't be shown: the kind's icon on the tint, at the face's
 * ratio (never a broken image), with the folder badge kept.
 */
function ImageFallback({
  ratio,
  className,
  badge,
}: {
  ratio: string;
  className?: string;
  badge?: ReactNode;
}) {
  return (
    <div
      data-face="image"
      className={cn(
        "relative flex w-full items-center justify-center overflow-hidden bg-muted",
        className,
      )}
      style={{ aspectRatio: ratio }}
    >
      <ImageIcon className="size-10 text-muted-foreground" aria-hidden />
      <FaceBadge badge={badge} />
    </div>
  );
}
