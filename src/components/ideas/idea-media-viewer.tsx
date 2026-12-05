"use client";

import { MediaViewerLazy, loadMediaViewer } from "@/components/media-viewer-lazy";
import { isViewerLink, mediaViewer } from "@/lib/media-viewer";
import { pearlParam } from "@/lib/media-viewer-url";
import { useMediaViewerUrl } from "@/lib/media-viewer-url-hook";
import { parseJsonLinks, type Link } from "@/utils/links";
import { useEffect } from "react";
import { toast } from "sonner";

/** The whole link (a mention carries only what its chip draws). */
async function fetchPearl(id: string): Promise<Link | null> {
  try {
    const response = await fetch(`/api/links/${encodeURIComponent(id)}`);
    if (!response.ok) return null;
    const link = parseJsonLinks([await response.json()])[0];
    return link && link.id === id && isViewerLink(link) ? link : null;
  } catch {
    // Offline or a bad answer: the same as not found.
    return null;
  }
}

/** Opens it on its own: no neighbours to move to, no card to morph from. */
function showAlone(link: Link) {
  mediaViewer.register([link]);
  mediaViewer.open(link.id, { standalone: true });
}

/** The mounted `IdeaMediaViewer`'s token; a new one each mount. */
let host: object | null = null;

/**
 * Opens an uploaded image or video in this page's viewer, where the user
 * is, instead of on Home. False when the page has no viewer
 * (`IdeaMediaViewer` isn't mounted), so the caller can go elsewhere.
 */
export function openPearlHere(id: string): boolean {
  const page = host;
  if (page === null) return false;
  // The dialog's chunk loads alongside the fetch, not after it.
  void loadMediaViewer().catch(() => {});
  void fetchPearl(id).then((link) => {
    // The page it was asked on is gone (Home now registers its own
    // pearls), or something else opened meanwhile: leave it.
    if (host !== page || mediaViewer.getSnapshot().currentId !== null) return;
    if (link) showAlone(link);
    else toast.error("Couldn't open this file");
  });
  return true;
}

/**
 * The idea page's media viewer: its mentions of uploaded images and videos
 * open here (`openPearlHere`). It binds `?pearl=` like Home's, so the open
 * file is in the URL, Back closes it, and a reload (or Back onto it) opens
 * it again; an id that isn't found, or isn't an image or video, goes quietly.
 */
export function IdeaMediaViewer() {
  const { pendingId, dismissPending } = useMediaViewerUrl();
  useEffect(() => {
    const token = {};
    host = token;
    return () => {
      if (host === token) host = null;
    };
  }, []);
  useEffect(() => {
    if (pendingId === null) return;
    const id = pendingId;
    let stale = false;
    void loadMediaViewer().catch(() => {});
    void fetchPearl(id).then((link) => {
      // The page moved on: unmounted, Back, or another pearl showing.
      if (
        stale ||
        pearlParam(location.search) !== id ||
        mediaViewer.getSnapshot().currentId !== null
      ) {
        return;
      }
      if (link) showAlone(link);
      else dismissPending(id);
    });
    return () => {
      stale = true;
    };
  }, [pendingId, dismissPending]);
  // Declared after the URL binding, so that's disposed first: leaving the
  // page takes the pearl (and an open viewer) without counting as a close.
  useEffect(() => () => mediaViewer.unregisterPage(), []);
  return <MediaViewerLazy />;
}
