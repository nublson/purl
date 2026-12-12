"use client";

import { LinkGrid, LinkGroup } from "@/components/link-group";
import { useLinkView } from "@/contexts/link-view-context";
import { LinkSelectionBar } from "@/components/link-selection-bar";
import { NewIdeaButton } from "@/components/new-idea-button";
import { LinkOmnibox } from "@/components/link-omnibox";
import {
  forgetLinkPreview,
  OmniboxSaveRow,
  OmniboxSearchAllRow,
} from "@/components/omnibox-rows";
import {
  OmniboxAddSection,
  useOmniboxAddResults,
} from "@/components/omnibox-add-section";
import { DropHandler } from "@/components/drop-handler";
import { PasteHandler } from "@/components/paste-handler";
import { MediaViewerLazy, loadMediaViewer } from "@/components/media-viewer-lazy";
import { UploadInput } from "@/components/upload-input";
import { useCompactBar } from "@/hooks/use-compact-bar";
import { useIsPhone } from "@/hooks/use-is-phone";
import { useCurrentUser } from "@/hooks/use-current-user";
import {
  LinkResultsSkeleton,
  OmniboxAddSkeleton,
} from "@/components/skeletons/home";
import { useLinksSyncActions, useLinksSyncState } from "@/hooks/use-links-sync";
import { useCurrentFolder, useFolders } from "@/hooks/use-folders";
import { useRealtimeSync } from "@/hooks/use-realtime-sync";
import { useReturnRefresh } from "@/hooks/use-return-refresh";
import { HOME_LINKS_PAGE_SIZE } from "@/lib/limits";
import {
  clearLeavingLinks,
  leavingFadeRemaining,
  LINKS_MOVED_EVENT,
  markLinksLeaving,
  settleLeavingLinks,
  useLeavingLinks,
  type LinksMovedDetail,
} from "@/lib/leaving-links";
import { coolPreviews } from "@/lib/link-preview-warmth";
import {
  linkSelection,
  setSelectableLinks,
  useIsSelectionActive,
} from "@/lib/link-selection";
import { isViewerLink, mediaViewer, onCloseSettled } from "@/lib/media-viewer";
import { pearlParam } from "@/lib/media-viewer-url";
import { useMediaViewerUrl } from "@/lib/media-viewer-url-hook";
import { isSameLinkUrl, omniboxSaveUrl } from "@/lib/omnibox";
import { captureFlip, playFlip, type FlipSnapshot } from "@/lib/flip";
import { cn } from "@/lib/utils";
import { usePendingLinkDeletes } from "@/lib/pending-link-deletes";
import { parsePastedUrls } from "@/lib/pasted-urls";
import type { PendingSave } from "@/lib/pending-save";
import {
  addPending,
  countUploading,
  removePending,
  updatePending,
  uploadingStatusText,
  type PendingUpload,
} from "@/lib/pending-upload";
import { requestSaveUrl } from "@/lib/save-link";
import {
  forgetUpload,
  retryUpload,
  UPLOAD_FILES_EVENT,
  uploadFiles,
  type UploadHandlers,
} from "@/lib/save-uploads";
import {
  NOTHING_SHARED_MESSAGE,
  SHARE_LOST_MESSAGE,
  SHARE_PARAM,
  SHARED_FILES_LOST_MESSAGE,
  takeShare,
} from "@/lib/share-target";
import { UPLOADS_UNAVAILABLE_MESSAGE } from "@/lib/upload-picker";
import { requestUsageRefresh } from "@/lib/usage-events";
import {
  countFeedItems,
  feedItemId,
  feedLinks,
  groupFeedByDate,
  mergeFeedGroups,
  parseJsonFeedGroups,
  type FeedGroup,
  type FeedItem,
} from "@/utils/feed";
import { parseJsonLinks, type Link } from "@/utils/links";
import {
  readTimeZoneCookie,
  serializeTimeZoneCookie,
  timeZoneToPersist,
} from "@/utils/time-zone";
import { BouncingDots } from "loading-dev";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { LinkGroupEmpty } from "./link-group-empty";

/** Wait after the last keystroke before the list follows the search field. */
const SEARCH_DEBOUNCE_MS = 250;
/** A first search slower than this shows a skeleton… */
const SEARCH_SKELETON_DELAY_MS = 300;
/** …for at least this long, so it doesn't blink. */
const SEARCH_SKELETON_MIN_MS = 300;

type LinksPageResponse = {
  groups: Parameters<typeof parseJsonFeedGroups>[0];
  nextCursor: string | null;
  total?: number;
  timeZone?: string;
};

async function fetchLinksPage(params: URLSearchParams) {
  const res = await fetch(`/api/links?${params}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load links (${res.status})`);
  const data = (await res.json()) as LinksPageResponse;
  return { ...data, groups: parseJsonFeedGroups(data.groups) };
}

/** Rows whose favicons load eagerly: about two phone screens. */
const EAGER_FAVICONS = 15;

/** Each item's folder (null: unfiled), by id: links and ideas alike. */
function foldersById(groups: FeedGroup[]) {
  return new Map(
    groups.flatMap((group) =>
      group.items.map((item) =>
        item.kind === "link"
          ? ([item.link.id, item.link.folderId ?? null] as const)
          : ([item.idea.id, item.idea.folderId] as const),
      ),
    ),
  );
}

/** Each item's kind by id, for the selection bar's copy ("2 items"). */
function kindsById(groups: FeedGroup[]) {
  return new Map(
    groups.flatMap((group) =>
      group.items.map((item) => [feedItemId(item), item.kind] as const),
    ),
  );
}

/** Every item's id, in display order. */
function feedIds(groups: FeedGroup[]): string[] {
  return groups.flatMap((group) => group.items.map(feedItemId));
}

export function HomeShell({
  userId,
  initialGroups,
  initialNextCursor,
  timeZone,
  folderId,
}: {
  userId: string | null;
  initialGroups: FeedGroup[];
  initialNextCursor: string | null;
  timeZone: string;
  /** Set on a `/folders/[slug]` page to scope every `/api/links` fetch to that folder. Omitted on /home. */
  folderId?: string;
}) {
  useRealtimeSync(userId);
  const { version } = useLinksSyncState();
  const { setLinksTotal } = useLinksSyncActions();
  const { refresh: refreshFolders } = useFolders();
  const currentFolder = useCurrentFolder();
  const isPhone = useIsPhone();
  const router = useRouter();
  const searchParams = useSearchParams();
  // The search field. `?q=` (from a folder's "Search all links") seeds it.
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  // The bottom bar shrinks to a pill while you scroll down the list, but
  // never while it's in use: text in the field, or links selected (the
  // selection bar sits a fixed distance above the full bar).
  const selectionActive = useIsSelectionActive();
  const {
    compact: barCompact,
    instant: barInstant,
    expand: expandBar,
  } = useCompactBar(Boolean(query) || selectionActive);
  // What the list is filtered by: the field, trimmed and debounced.
  const [searchQuery, setSearchQuery] = useState("");
  const searchQueryRef = useRef("");
  // The search `nextCursor` belongs to: a cursor only pages the list it came
  // from, so loadMore never sends an old list's cursor with a new query.
  const cursorQueryRef = useRef("");
  // The search the list on screen answers ("" for the whole list, as the
  // server rendered it). Until it catches up with the field, the list shows
  // a skeleton instead of the previous answer.
  const [loadedQuery, setLoadedQuery] = useState("");
  const [groups, setGroups] = useState(initialGroups);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  // Files on their way to becoming pearls (`uploadFiles`), first in "Today".
  const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([]);
  // Uploads whose pearl exists: the next reload that commits takes their
  // items away in the same update that brings the pearls (in its glide).
  const landedUploadsRef = useRef(new Set<string>());
  // The link just saved, while its row plays the arrival.
  const [arrivingId, setArrivingId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // The zone the displayed groups were labeled in; pages from another zone
  // must not be merged into them.
  const [groupsTimeZone, setGroupsTimeZone] = useState(timeZone);

  // Re-seed from the server when the route re-renders with new data.
  const [seed, setSeed] = useState(initialGroups);
  if (seed !== initialGroups) {
    setSeed(initialGroups);
    setGroups(initialGroups);
    setNextCursor(initialNextCursor);
    setGroupsTimeZone(timeZone);
  }

  const groupsRef = useRef(groups);
  useEffect(() => {
    groupsRef.current = groups;
  }, [groups]);
  const reloadSeq = useRef(0);

  // FLIP (src/lib/flip.ts): record where every `[data-flip]` element is, let
  // the change render, then (layout effect, before paint) glide each from
  // where it was. `glide()` goes right before a state update that moves rows:
  // a batch's link landing under its indicator, the indicator leaving, a
  // pasted link's Save row going, a link joining a folder from the Add
  // section.
  const flipRef = useRef<FlipSnapshot | null>(null);
  const [flipCount, setFlipCount] = useState(0);
  useLayoutEffect(() => {
    const before = flipRef.current;
    flipRef.current = null;
    // A microtask later: the grid's masonry places its cards in a mutation
    // observer, which runs after this commit's layout effects, so reading
    // the rows now would see them before they're placed. Still before paint.
    if (before) queueMicrotask(() => playFlip(before));
  }, [flipCount]);
  const glide = useCallback(() => {
    flipRef.current = captureFlip();
    setFlipCount((count) => count + 1);
  }, []);

  /**
   * Re-fetches exactly as many links as are loaded, so pages stay consistent
   * after inserts/deletes; `fresh` starts over from the first page (a new
   * search). Follows the current search. `reconcile` (the data changed,
   * maybe elsewhere): the selection keeps only links in the fresh list, so
   * a selected link a search hid can't linger after being deleted or moved
   * out in another tab.
   */
  const takeLandedUploads = useCallback(() => {
    const landed = new Set(landedUploadsRef.current);
    landedUploadsRef.current.clear();
    return landed;
  }, []);

  const reload = useCallback(async ({
    fresh = false,
    glide: glideRows = false,
    endsBatch = false,
    reconcile = false,
  }: {
    fresh?: boolean;
    glide?: boolean;
    endsBatch?: boolean;
    reconcile?: boolean;
  } = {}) => {
    const seq = ++reloadSeq.current;
    const startedAt = Date.now();
    const limit = fresh
      ? HOME_LINKS_PAGE_SIZE
      : Math.max(countFeedItems(groupsRef.current), HOME_LINKS_PAGE_SIZE);
    try {
      const params = new URLSearchParams({ limit: String(limit) });
      const query = searchQueryRef.current;
      if (folderId) params.set("folderId", folderId);
      if (query) params.set("q", query);
      const page = await fetchLinksPage(params);
      if (seq !== reloadSeq.current) return;
      // Rows moved out are still fading: let that finish before they go.
      const wait = leavingFadeRemaining();
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (seq !== reloadSeq.current) return;
      }
      // `glideRows`: the rows already on screen slide to their new places
      // (a batch's link landing under its indicator) instead of jumping.
      if (glideRows) glide();
      // A batch's last link lands where its indicator was: they go in one
      // update, so the rows below stay put (no drop and spring back).
      if (endsBatch) setPendingSave(null);
      // Uploads that landed before this reload began: their pearls are in
      // `page`, so their items leave in this same update.
      const landed = takeLandedUploads();
      if (landed.size > 0) {
        setPendingUploads((list) => list.filter((item) => !landed.has(item.id)));
      }
      setGroups(page.groups);
      setNextCursor(page.nextCursor);
      if (reconcile) {
        linkSelection.retain(feedIds(page.groups));
      }
      cursorQueryRef.current = query;
      setLoadedQuery(query);
      // The list now says where every row is: rows faded out by a move
      // before this reload began are gone (or back, after Undo).
      settleLeavingLinks(startedAt);
      if (page.timeZone) setGroupsTimeZone(page.timeZone);
      if (typeof page.total === "number") setLinksTotal(page.total);
    } catch {
      // Keep the current list; the next change or reload will retry. It
      // stands as this search's answer, rather than a skeleton that never
      // ends.
      if (seq === reloadSeq.current) {
        setLoadedQuery(searchQueryRef.current);
        // No reload is coming to bring landed pearls: their items go now
        // (the next change or reload shows the pearls).
        const landed = takeLandedUploads();
        if (landed.size > 0) {
          setPendingUploads((list) =>
            list.filter((item) => !landed.has(item.id)),
          );
        }
      }
    }
  }, [setLinksTotal, folderId, glide, takeLandedUploads]);

  // A folder page: links moved out of it fade out (like a delete) before
  // the reload drops them.
  useEffect(() => {
    if (!folderId) return;
    const onMoved = (event: Event) => {
      const { ids, folderId: target } = (event as CustomEvent<LinksMovedDetail>)
        .detail;
      if (target === folderId) return;
      const shown = new Set(feedIds(groupsRef.current));
      markLinksLeaving(ids.filter((id) => shown.has(id)));
    };
    window.addEventListener(LINKS_MOVED_EVENT, onMoved);
    return () => {
      window.removeEventListener(LINKS_MOVED_EVENT, onMoved);
      // The marks belong to this page's list: another folder (where the
      // links may have moved) must not hide them.
      clearLeavingLinks();
    };
  }, [folderId]);

  // The list follows the search field, a moment after typing stops.
  useEffect(() => {
    const next = query.trim();
    const timer = setTimeout(() => setSearchQuery(next), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (searchQuery === searchQueryRef.current) return;
    searchQueryRef.current = searchQuery;
    void reload({ fresh: true });
  }, [searchQuery, reload]);

  // `?q=` has done its job once read: drop it so a reload or share of the
  // URL doesn't bring back a stale search.
  useEffect(() => {
    if (!searchParams.has("q")) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the field holds a URL: the URL to save, and whether it's already
  // in the list.
  const saveUrl = omniboxSaveUrl(query);
  // Several links pasted into the field (the browser flattens the lines to
  // spaces): one Save row each, and Enter saves them all. Over the cap, no
  // rows (and no previews); Enter explains.
  const pasted = useMemo(() => parsePastedUrls(query), [query]);
  const pastedUrls = useMemo(
    () => (pasted.urls.length >= 2 ? pasted.urls : []),
    [pasted.urls],
  );
  const savableUrls = pasted.tooMany ? [] : pastedUrls;
  const alreadySaved =
    saveUrl !== null &&
    feedLinks(groups).some((link) => isSameLinkUrl(link.url, saveUrl));
  // A folder's search also finds your other links and ideas, to add here.
  // A URL in the field is the Save row's (saving it files it here).
  const otherResults = useOmniboxAddResults(folderId, searchQuery);
  const addItems = useMemo(
    () =>
      saveUrl
        ? otherResults.items.filter(
            (item) =>
              item.kind !== "link" || !isSameLinkUrl(item.link.url, saveUrl),
          )
        : otherResults.items,
    [otherResults.items, saveUrl],
  );

  // A search on its way (typing, its debounce, the list's reload and, in a
  // folder, the Add section's fetch). Meanwhile the page keeps the last
  // whole answer (`settled`: the list and the Add section together, for
  // one search), dimmed, and swaps it all at once: no "Search all" ahead of
  // its results, no "no match" flashing between two searches.
  const typedQuery = query.trim();
  const pending =
    typedQuery !== loadedQuery ||
    Boolean(folderId && typedQuery && otherResults.loading);
  const [settled, setSettled] = useState(() => ({
    query: loadedQuery,
    groups: initialGroups,
    nextCursor: initialNextCursor,
    addItems,
    addHasMore: otherResults.hasMore,
  }));
  if (
    !pending &&
    (settled.query !== loadedQuery ||
      settled.groups !== groups ||
      settled.nextCursor !== nextCursor ||
      settled.addItems !== addItems ||
      settled.addHasMore !== otherResults.hasMore)
  ) {
    setSettled({
      query: loadedQuery,
      groups,
      nextCursor,
      addItems,
      addHasMore: otherResults.hasMore,
    });
  }
  const addResults = useMemo(
    () => ({ ...otherResults, items: settled.addItems, hasMore: settled.addHasMore }),
    [otherResults, settled.addItems, settled.addHasMore],
  );

  // The first search from the whole list has nothing relevant to keep on
  // screen: if it takes a moment (300ms), a skeleton stands in for its
  // answer, and once shown stays at least as long, so it never blinks.
  // Refining a search keeps the previous results (dimmed) instead.
  // The same going back: clearing the field after an answer with no list
  // (a pasted URL's Save rows, a search that matched nothing) has no rows to
  // keep on screen either. There the skeleton is on screen from the first
  // frame (its rows just left, so waiting would show an empty page).
  const returningToList = typedQuery === "" && settled.groups.length === 0;
  const wantsSkeleton =
    pending &&
    ((settled.query === "" && typedQuery !== "") || returningToList);
  const [skeletonHeld, setSkeletonHeld] = useState(false);
  const skeletonShown = skeletonHeld || (wantsSkeleton && returningToList);
  const skeletonSinceRef = useRef(0);
  useEffect(() => {
    if (wantsSkeleton && !skeletonHeld) {
      const timer = setTimeout(
        () => {
          skeletonSinceRef.current = Date.now();
          setSkeletonHeld(true);
        },
        returningToList ? 0 : SEARCH_SKELETON_DELAY_MS,
      );
      return () => clearTimeout(timer);
    }
    if (!pending && skeletonHeld) {
      const shownFor = Date.now() - skeletonSinceRef.current;
      const timer = setTimeout(
        () => setSkeletonHeld(false),
        Math.max(0, SEARCH_SKELETON_MIN_MS - shownFor),
      );
      return () => clearTimeout(timer);
    }
  }, [wantsSkeleton, pending, skeletonHeld, returningToList]);
  // The previous answer, while the next one loads: stepped back after a
  // beat (no flicker when it's quick), back at once when it lands.
  const dimClass = cn(
    "transition-opacity duration-150 ease-out motion-reduce:transition-none",
    pending && !skeletonShown ? "opacity-60 delay-150" : "delay-0",
  );
  // A link or idea added from the Add section joins this folder's results at once,
  // under its day (as the server will list it), gliding there from its row
  // in the section while everything it displaces slides into place (FLIP:
  // positions recorded here, played once that render is on screen). The
  // reload that follows the move confirms it; a failed move takes it out.
  const onAddingFromSearch = useCallback(
    (item: FeedItem) => {
      glide();
      const id = feedItemId(item);
      // A reload already on its way predates this: its list mustn't drop
      // the item again (the move's own reload replaces it).
      reloadSeq.current++;
      // Filed here now. A move isn't an edit: an idea keeps its updatedAt,
      // so it lands under the same day the server will list it.
      const filed: FeedItem =
        item.kind === "link"
          ? { kind: "link", link: { ...item.link, folderId: folderId ?? null } }
          : { kind: "idea", idea: { ...item.idea, folderId: folderId ?? null } };
      setGroups((current) =>
        groupFeedByDate(
          [
            ...current.flatMap((group) =>
              group.items.filter((other) => feedItemId(other) !== id),
            ),
            filed,
          ],
          { timeZone: groupsTimeZone },
        ),
      );
      // Out again (Undo, or the move failed): it glides back to its row in
      // the Add section, which the caller restores in the same update. On
      // Undo the revert's own reload follows once it's saved (reloading now
      // would still find the link here); a failed move reloads at once.
      return ({ reload: reloadNow }: { reload: boolean }) => {
        glide();
        reloadSeq.current++;
        setGroups((current) =>
          current
            .map((group) => ({
              ...group,
              items: group.items.filter((other) => feedItemId(other) !== id),
            }))
            .filter((group) => group.items.length > 0),
        );
        if (reloadNow) void reload();
      };
    },
    [folderId, groupsTimeZone, reload, glide],
  );
  const saveFromField = useCallback(() => {
    if (pastedUrls.length > 0) {
      // Every link in the field, as one batch (one summary toast). Over the
      // cap nothing is saved: the field stays, so you can trim it.
      for (const url of pastedUrls) forgetLinkPreview(url);
      if (!pasted.tooMany) {
        setQuery("");
        setSearchQuery("");
      }
      if (!requestSaveUrl(pastedUrls.join("\n"))) {
        toast.error("Unable to save the links yet. Try again in a moment.");
      }
      return;
    }
    if (!saveUrl) return;
    // Its preview's "saved" is about to be wrong.
    forgetLinkPreview(saveUrl);
    // Back to the whole list first, so the new row shows where it lands.
    setQuery("");
    setSearchQuery("");
    if (!requestSaveUrl(saveUrl)) {
      toast.error("Unable to save the link yet. Try again in a moment.");
    }
  }, [saveUrl, pastedUrls, pasted.tooMany]);

  // + on one of several pasted links: saves it and leaves the rest in the
  // field, each still with its row.
  const saveOneFromField = useCallback(
    (url: string) => {
      forgetLinkPreview(url);
      // Its row goes: the rows below glide up.
      glide();
      setQuery((current) =>
        parsePastedUrls(current)
          .urls.filter((other) => !isSameLinkUrl(other, url))
          .join(" "),
      );
      if (!requestSaveUrl(url)) {
        toast.error("Unable to save the link yet. Try again in a moment.");
      }
    },
    [glide],
  );

  // Coming back after a while (e.g. an installed app resumed on iOS, whose
  // Realtime connection may have dropped while suspended) quietly reloads
  // the list (and with it Home's total) and the folder counts.
  useReturnRefresh(() => {
    refreshFolders();
    void reload({ reconcile: true });
  });

  // If the browser's time zone differs from the one the server resolved (and
  // from what's already cookied), persist it and reload once so grouping
  // matches the viewer instead of the server's guess. Runs once on mount:
  // `reload` is stable and `timeZoneToPersist` only returns non-null the
  // first time the cookie needs to change, so this can't loop.
  useEffect(() => {
    try {
      const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const zone = timeZoneToPersist({
        browser,
        server: timeZone,
        cookie: readTimeZoneCookie(document.cookie),
      });
      if (zone) {
        document.cookie = serializeTimeZoneCookie(zone);
        // Cookies can be blocked (e.g. private browsing); only reload if the
        // write actually took, otherwise this would reload on every mount.
        if (readTimeZoneCookie(document.cookie) === zone) void reload();
      }
    } catch {
      // Leave the server-grouped list as-is.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    // A new search is loading: this cursor is the old list's.
    const query = searchQueryRef.current;
    if (cursorQueryRef.current !== query) return;
    setLoadingMore(true);
    const seq = reloadSeq.current;
    try {
      const params = new URLSearchParams({
        limit: String(HOME_LINKS_PAGE_SIZE),
        cursor: nextCursor,
      });
      if (folderId) params.set("folderId", folderId);
      if (query) params.set("q", query);
      const page = await fetchLinksPage(params);
      // A reload started meanwhile already has fresher data.
      if (seq !== reloadSeq.current || cursorQueryRef.current !== query) return;
      // The time zone changed under the list (e.g. the cookie correction
      // above): relabel everything instead of mixing headings from two zones.
      if (page.timeZone && page.timeZone !== groupsTimeZone) {
        void reload();
        return;
      }
      setGroups((current) => mergeFeedGroups(current, page.groups));
      setNextCursor(page.nextCursor);
    } catch {
      // Sentinel stays visible; scrolling again retries.
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, groupsTimeZone, reload, folderId]);

  // Reload when a save, edit, delete, or remote update bumps the version
  // (skipping the version this list mounted with).
  const handledVersion = useRef(version);
  useEffect(() => {
    if (version === handledVersion.current) return;
    handledVersion.current = version;
    void reload({ reconcile: true });
  }, [version, reload]);

  // Leaving /home without a mouse-leave (e.g. keyboard navigation) must not
  // carry the "preview already open" state back to the next visit.
  useEffect(() => coolPreviews, []);

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !nextCursor) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [nextCursor, loadMore]);

  const onPasteStart = useCallback(
    (url: string, progress?: PendingSave["progress"]) => {
      setPendingSave({ url, progress });
    },
    [],
  );

  const onSaveSuccess = useCallback(
    async (
      newLinkId?: string,
      opts?: { quiet?: boolean; last?: boolean },
    ) => {
      // Set before the reload, so the real row mounts already arriving.
      if (newLinkId) setArrivingId(newLinkId);
      // In a batch the indicator stays put and the link lands under it: the
      // rows below glide down a row instead of jumping. An upload's pearl
      // takes its pending item's slot (see `landedUploadsRef`).
      await reload({ glide: opts?.quiet, endsBatch: opts?.last });
      // One link of a multi-link paste: the batch's indicator stays until the
      // last one is in (`onBatchDone`), so it doesn't blink between links.
      if (!opts?.quiet) setPendingSave(null);
      // Once the row is in, give the arrival (200ms + the domain's 40ms) time
      // to play, then stop marking it (unless a newer save took over).
      if (newLinkId) {
        setTimeout(
          () => setArrivingId((id) => (id === newLinkId ? null : id)),
          500,
        );
      }
      // One link of a multi-link paste: the batch toasts and refreshes the
      // folder counts once, when it's done (`onBatchDone`).
      if (opts?.quiet) return;
      // The new row is only visual; announce the save for screen readers too.
      // On a folder page, `saveLink` (via PasteHandler's own
      // `useCurrentFolder()`, which inside the page's CurrentFolderProvider
      // always resolves to this `folderId`) already toasted "Saved to
      // {name}"/"Moved to {name}" — skip the generic toast so it isn't doubled.
      if (!folderId) toast.success("Link saved");
      // A save here files the link into this folder (a re-saved URL moves in
      // from elsewhere), so folder counts change. `reload()` above only
      // refreshes this list, not the folder list behind the header's counts.
      else refreshFolders();
    },
    [reload, folderId, refreshFolders],
  );

  const onBatchDone = useCallback(() => {
    // Normally the last link's landing already took the indicator's place.
    // When it didn't (the last link failed), the rows below glide up into
    // the gap instead.
    glide();
    setPendingSave(null);
    if (folderId) refreshFolders();
  }, [folderId, refreshFolders, glide]);

  const onSaveError = useCallback(() => {
    setPendingSave(null);
  }, []);

  // Leaving the page stops its batches: queued files don't start. Made in
  // the effect below (Strict Mode's rehearsal unmount aborts its own).
  const uploadsAbort = useRef<AbortController | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const { uploadsEnabled } = useCurrentUser();
  // Uploads (`uploadFiles`): each file's pending item from its start until
  // its pearl lands in its slot; a failed one stays with Retry and Dismiss.
  const uploadHandlers = useMemo<UploadHandlers | null>(() => {
    if (!userId) return null;
    return {
      userId,
      folderId: folderId ?? null,
      onStart: (item) => {
        // The rows below make room for it.
        glide();
        setPendingUploads((list) => addPending(list, item));
      },
      onProgress: (id, progress) =>
        setPendingUploads((list) => updatePending(list, id, { progress })),
      onPreview: (id, patch) =>
        setPendingUploads((list) => updatePending(list, id, patch)),
      onDone: async (id, link) => {
        // Marked before the reload starts, so whichever reload commits
        // next (this one, or a newer one overtaking it) has the pearl.
        landedUploadsRef.current.add(id);
        await onSaveSuccess(link.id, { quiet: true });
      },
      onError: (id, message) =>
        setPendingUploads((list) =>
          updatePending(list, id, { status: "failed", message }),
        ),
      onBatchDone: ({ uploaded }) => {
        if (uploaded === 0) return;
        // Settings → Usage's storage line.
        requestUsageRefresh();
        // A save here files the pearls into this folder: its count changed.
        if (folderId) refreshFolders();
      },
    };
  }, [userId, folderId, glide, onSaveSuccess, refreshFolders]);

  /** What the entry points (+ menu, drop, paste) call, via `requestUploadFiles`. */
  const startUploads = useCallback(
    (files: File[]) => {
      if (!uploadHandlers) return;
      void uploadFiles(files, {
        ...uploadHandlers,
        signal: uploadsAbort.current?.signal,
      });
    },
    [uploadHandlers],
  );
  useEffect(() => {
    const onUploadFiles = (event: Event) => {
      const files = (event as CustomEvent<File[]>).detail;
      if (!uploadHandlers || !Array.isArray(files)) return;
      event.preventDefault();
      startUploads(files);
    };
    window.addEventListener(UPLOAD_FILES_EVENT, onUploadFiles);
    return () => window.removeEventListener(UPLOAD_FILES_EVENT, onUploadFiles);
  }, [startUploads, uploadHandlers]);

  // A share from another app (the Web Share Target, src/lib/share-target.ts)
  // lands here flagged `?share=1`; the share itself is handed over by the
  // worker's stash or the route's cookie, never by the URL (anyone can send
  // a user to a Purl address). Its URLs save through the paste flow
  // (PasteHandler's listener is registered by now: a child's effect runs
  // first), its files upload like dropped ones. Taken once (the ref:
  // StrictMode runs effects twice) and the flag dropped from the URL, like
  // `?q=`, so a reload doesn't look again.
  const shareTaken = useRef(false);
  useEffect(() => {
    if (shareTaken.current || !searchParams.has(SHARE_PARAM)) return;
    shareTaken.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete(SHARE_PARAM);
    window.history.replaceState(window.history.state, "", url);

    void takeShare().then((share) => {
      if (!share) {
        toast.error(SHARE_LOST_MESSAGE);
        return;
      }
      if (share.urls.length > 0 && !requestSaveUrl(share.urls.join("\n"))) {
        toast.error("Unable to save the link yet. Try again in a moment.");
      }
      if (share.fileCount > 0) {
        if (!uploadsEnabled) {
          toast.error(UPLOADS_UNAVAILABLE_MESSAGE);
        } else if (share.files.length === 0) {
          toast.error(SHARED_FILES_LOST_MESSAGE);
        } else {
          startUploads(share.files);
        }
      } else if (share.urls.length === 0) {
        toast.error(NOTHING_SHARED_MESSAGE);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadActions = useMemo(
    () => ({
      onRetry: (id: string) => {
        if (!uploadHandlers) return;
        setPendingUploads((list) =>
          updatePending(list, id, { status: "uploading", progress: 0, message: null }),
        );
        void retryUpload(id, {
          ...uploadHandlers,
          signal: uploadsAbort.current?.signal,
        }).then((ran) => {
          // Its file is gone: nothing to retry, so the item goes too.
          if (!ran) setPendingUploads((list) => removePending(list, id));
        });
      },
      onDismiss: (id: string) => {
        forgetUpload(id);
        // The rows below close the gap.
        glide();
        setPendingUploads((list) => removePending(list, id));
      },
    }),
    [uploadHandlers, glide],
  );

  // Leaving the page drops its pending items: their files go too.
  const pendingUploadsRef = useRef(pendingUploads);
  useEffect(() => {
    pendingUploadsRef.current = pendingUploads;
  }, [pendingUploads]);
  useEffect(() => {
    const abort = new AbortController();
    uploadsAbort.current = abort;
    return () => {
      abort.abort();
      for (const item of pendingUploadsRef.current) forgetUpload(item.id);
    };
  }, []);
  const uploads = useMemo(
    () => ({ items: pendingUploads, actions: uploadActions }),
    [pendingUploads, uploadActions],
  );
  const uploadingCount = countUploading(pendingUploads);

  const { view } = useLinkView();
  // What's on screen: the settled answer (see `settled`).
  const shownGroups = settled.groups;
  const todayGroup = shownGroups.find((g) => g.label === "Today");

  // Optimistic rows only for what this tab is saving or uploading.
  const showSkeleton = pendingSave !== null || pendingUploads.length > 0;
  const showSyntheticToday = showSkeleton && !todayGroup;
  // Every loaded link deleted (awaiting Undo) and nothing left to load reads
  // as empty, so the empty state shows instead of a blank list.
  const pendingDeletes = usePendingLinkDeletes();
  const leavingLinks = useLeavingLinks();
  const isHidden = (id: string) =>
    pendingDeletes.get(id) === "hidden" ||
    leavingLinks.get(id)?.phase === "hidden";
  // The first screenful of favicons loads right away (not lazily), so the
  // rows people see first don't wait on the scroll observer: each group
  // gets what's left of the budget after the groups above it. Hidden rows
  // (deleted, moved out) don't render, so they don't spend it.
  const eagerFaviconsByGroup = shownGroups.reduce<number[]>((counts, group, index) => {
    const used = counts.reduce((sum, count) => sum + count, 0);
    const visible = group.items.filter((item) => !isHidden(feedItemId(item))).length;
    counts[index] = Math.min(visible, EAGER_FAVICONS - used);
    return counts;
  }, []);
  const allLinksHidden =
    !nextCursor &&
    shownGroups.every((group) =>
      group.items.every((item) => isHidden(feedItemId(item))),
    );

  // The selectable links are the ones on screen, in display order. A search
  // only hides links, so the selection outlives it; only the whole list (no
  // search, every page loaded) drops selected links missing from it. Links
  // that leave for good (deleted, moved out of this folder) leave the
  // selection as they go.
  // The list on screen and its cursor come from the same answer (`settled`).
  const listComplete = !settled.query && !settled.nextCursor;
  // `?pearl=<id>` (a reload, a shared link, Back onto a pearl's entry): the
  // viewer opens on it once the list below registers it. A pearl the list
  // doesn't have (past the first page, which is already here from the
  // server) is fetched on its own and opens standalone: no neighbours, and
  // no card to morph from, so the dialog fades. Not found, not an image or
  // video (an audio pearl plays in place, never in the viewer) or not
  // reachable: the param goes, quietly. Declared before the unmount
  // cleanup below, so the URL binding is disposed first when the page goes.
  const { pendingId, dismissPending } = useMediaViewerUrl();
  const [deepLinked, setDeepLinked] = useState<Link | null>(null);
  useEffect(() => {
    if (pendingId === null) return;
    const id = pendingId;
    let stale = false;
    // The dialog's chunk loads alongside, not after the fetch. A failed
    // prefetch is fine: mounting the viewer loads it again.
    void loadMediaViewer().catch(() => {});
    // Stale once the page moved on: unmounted or another pending pearl
    // (cleanup), the URL no longer naming it (Back), or the viewer showing
    // something else meanwhile.
    const current = () =>
      !stale &&
      pearlParam(location.search) === id &&
      mediaViewer.getSnapshot().currentId === null;
    void (async () => {
      let link: Link | undefined;
      try {
        const response = await fetch(`/api/links/${encodeURIComponent(id)}`);
        if (response.ok) link = parseJsonLinks([await response.json()])[0];
      } catch {
        // Offline or a bad answer: the same as not found.
      }
      if (!current()) return;
      if (!link || link.id !== id || !isViewerLink(link)) {
        dismissPending(id);
        return;
      }
      setDeepLinked(link);
      const { items } = mediaViewer.getSnapshot();
      mediaViewer.register([...items.filter((item) => item.id !== id), link]);
      mediaViewer.open(link.id, { standalone: true });
    })();
    return () => {
      stale = true;
    };
  }, [pendingId, dismissPending]);
  // It stays registered until the viewer's close settles, then leaves with
  // the list's next registration (the dialog stays mounted for its exit,
  // even when that was the page's only pearl: `MediaViewerLazy`).
  useEffect(() => {
    if (deepLinked === null) return;
    return onCloseSettled(() => setDeepLinked(null));
  }, [deepLinked]);

  // The media viewer steps through the same links (its image and video
  // pearls; audio plays in place, ideas aren't pearls), in the same order.
  // Selection takes every item, links and ideas alike.
  useEffect(() => {
    const shown: string[] = [];
    const shownLinks: Link[] = [];
    const gone: string[] = [];
    for (const group of shownGroups) {
      for (const item of group.items) {
        const id = feedItemId(item);
        const hidden =
          pendingDeletes.get(id) === "hidden" ||
          leavingLinks.get(id)?.phase === "hidden";
        if (hidden) {
          gone.push(id);
        } else {
          shown.push(id);
          if (item.kind === "link") shownLinks.push(item.link);
        }
      }
    }
    if (gone.length) linkSelection.remove(gone);
    setSelectableLinks(shown, { complete: listComplete });
    // A pearl opened from the URL that the list doesn't show, last.
    if (deepLinked && !shownLinks.some((link) => link.id === deepLinked.id)) {
      shownLinks.push(deepLinked);
    }
    mediaViewer.register(shownLinks.filter(isViewerLink));
  }, [shownGroups, pendingDeletes, leavingLinks, listComplete, deepLinked]);
  // Leaving the page takes its pearls (and an open viewer) with it,
  // without counting as a close (the URL keeps `?pearl=`).
  useEffect(() => () => mediaViewer.unregisterPage(), []);

  // Each item (link or idea) loaded in this list, searches included, for
  // the selection bar: its folder ("Remove from folders") and its kind (the
  // bar's copy: links, ideas or items), also for selected items the
  // current search hides. A newer load wins.
  const [knownFolders, setKnownFolders] = useState(() => ({
    groups,
    byId: foldersById(groups),
    kinds: kindsById(groups),
  }));
  if (knownFolders.groups !== groups) {
    setKnownFolders({
      groups,
      byId: new Map([...knownFolders.byId, ...foldersById(groups)]),
      kinds: new Map([...knownFolders.kinds, ...kindsById(groups)]),
    });
  }
  const folderById = knownFolders.byId;
  const folderOf = useCallback(
    (id: string) => (folderById.has(id) ? (folderById.get(id) ?? null) : undefined),
    [folderById],
  );
  const kindById = knownFolders.kinds;
  const kindOf = useCallback((id: string) => kindById.get(id), [kindById]);

  // A selection belongs to one list: switching folders or leaving drops it.
  useEffect(() => () => linkSelection.clear(), [folderId]);

  const listShown = !((!shownGroups.length || allLinksHidden) && !showSyntheticToday);
  const shownQuery = settled.query;
  // Whether the answer on screen was one with Save rows (a URL or several):
  // judged on the settled query, not the field's text, so clearing the field
  // doesn't flash "Nothing matches" while the whole list loads.
  const settledOffersSave =
    Boolean(omniboxSaveUrl(shownQuery)) ||
    parsePastedUrls(shownQuery).urls.length >= 2;
  // On a folder page with a search: your other links that match, to add
  // here. Under the folder's matches, a day group's gap below them.
  const addSection =
    folderId && currentFolder && shownQuery ? (
      <OmniboxAddSection
        folder={currentFolder}
        results={addResults}
        onAdding={onAddingFromSearch}
      />
    ) : null;

  return (
    <>
      {/* Always mounted (only its text changes), so each count is read. */}
      <span className="sr-only" role="status">
        {uploadingCount > 0 ? uploadingStatusText(uploadingCount) : ""}
      </span>
      <PasteHandler
        onPasteStart={onPasteStart}
        onSaveSuccess={onSaveSuccess}
        onSaveError={onSaveError}
        onBatchDone={onBatchDone}
      />
      <MediaViewerLazy />
      {/* The other ways in: files dropped on the page (or a dragged link),
          and the picker (`U`, or the search field's Add files button). */}
      <DropHandler folder={folderId ? currentFolder : null} />
      <UploadInput inputRef={uploadInputRef} />
      {savableUrls.length > 0 ? (
        <div className="wrapper-private flex flex-col">
          {savableUrls.map((url, index) => (
            <OmniboxSaveRow
              key={url}
              url={url}
              arriveIndex={index}
              alreadySaved={false}
              folderName={folderId ? currentFolder?.name : undefined}
              onSave={() => saveOneFromField(url)}
            />
          ))}
        </div>
      ) : saveUrl && !alreadySaved ? (
        // A row, so the list's column in the grid view too. A URL that's
        // already in the list below isn't offered again: the link is the
        // answer (a second row for it read as a duplicate).
        <div className="wrapper-private">
          <OmniboxSaveRow
            url={saveUrl}
            alreadySaved={false}
            folderName={folderId ? currentFolder?.name : undefined}
            onSave={saveFromField}
          />
        </div>
      ) : null}
      {skeletonShown ? (
        <div aria-busy className="flex w-full flex-col gap-8">
          <span className="sr-only" role="status">
            Searching links
          </span>
          <LinkResultsSkeleton rows={3} cards={4} />
          {folderId && typedQuery ? <OmniboxAddSkeleton /> : null}
        </div>
      ) : !listShown ? (
        // A URL that matches nothing: the Save row above is the answer.
        // In a folder, so are your other links that match (below).
        (shownQuery && settledOffersSave) ||
        (folderId && shownQuery && addResults.items.length > 0) ? null : (
          <div className={dimClass}>
            <LinkGroupEmpty
              inFolder={Boolean(folderId)}
              query={shownQuery || undefined}
            />
          </div>
        )
      ) : (
        // Leaving the list resets the preview hover delay (see
        // link-preview-warmth); gaps between date groups don't.
        <div
          aria-busy={pending || undefined}
          className={cn("flex flex-col gap-8", dimClass)}
          onMouseLeave={coolPreviews}
        >
          {view === "grid" ? (
            <LinkGrid
              newLinkId={arrivingId}
              groups={[
                ...(showSyntheticToday
                  ? [
                      {
                        label: "Today",
                        items: [],
                        pending: pendingSave,
                        uploads,
                      },
                    ]
                  : []),
                ...shownGroups.map((group, groupIndex) => ({
                  label: group.label,
                  items: group.items,
                  pending: group.label === "Today" ? pendingSave : null,
                  uploads: group.label === "Today" ? uploads : undefined,
                  eagerFavicons: eagerFaviconsByGroup[groupIndex],
                })),
              ]}
            />
          ) : null}
          {/* One keyed list, with the synthetic "Today" (nothing saved today
              yet) first: when the first link lands the group becomes the real
              one under the same key, so a batch's indicator isn't remounted. */}
          {view !== "grid" &&
            (showSyntheticToday
              ? [{ label: "Today", items: [] as FeedItem[] }, ...shownGroups]
              : shownGroups
            ).map((group, groupIndex) => (
              <LinkGroup
                key={group.label}
                label={group.label}
                items={group.items}
                newLinkId={arrivingId}
                pending={group.label === "Today" ? pendingSave : null}
                uploads={group.label === "Today" ? uploads : undefined}
                eagerFavicons={
                  eagerFaviconsByGroup[groupIndex - (showSyntheticToday ? 1 : 0)]
                }
              />
            ))}
          {/* Once every folder match is loaded (until then, it waits
              below the loader). */}
          {nextCursor ? null : addSection}
          {/* Always rendered with the list, so the status region is in place
              before "Loading more links" is announced and its height never
              appears or disappears (including when the last page loads). The
              scroll sentinel sits inside it, absolutely positioned, so
              removing it after the last page doesn't shift layout either. */}
          <div
            role="status"
            className="relative flex h-10 w-full items-center justify-center text-muted-foreground"
          >
            {nextCursor && (
              <div
                ref={sentinelRef}
                aria-hidden
                className="absolute inset-x-0 top-0 h-px"
              />
            )}
            {loadingMore ? (
              <>
                {/* The library sizes dots at 22% of `size` (4.4px here), which
                    lands them on fractional pixels and antialiasing smears
                    them into ovals. Pin dot and gap to whole pixels. */}
                <BouncingDots size={20} className="gap-1! *:size-1!" />
                <span className="sr-only">Loading more links</span>
              </>
            ) : null}
          </div>
          {nextCursor ? addSection : null}
        </div>
      )}
      {/* No folder matches (the list isn't shown): the section is all there is. */}
      {listShown || skeletonShown ? null : (
        <div className={dimClass}>{addSection}</div>
      )}
      {/* A folder searches only itself; this widens it to every link. It
          comes with its search's results (under the skeleton, the search
          being typed), in the list's column whatever the view. */}
      {folderId && (skeletonShown ? typedQuery : shownQuery) ? (
        <div
          data-flip="search-all"
          className={cn("wrapper-private", !skeletonShown && dimClass)}
        >
          <OmniboxSearchAllRow
            query={skeletonShown ? typedQuery : shownQuery}
            onSearchAll={() =>
              router.push(
                `/home?q=${encodeURIComponent(skeletonShown ? typedQuery : shownQuery)}`,
              )
            }
          />
        </div>
      ) : null}
      {/* Pinned to the bottom, so they come last in the page too: keyboard
          order follows the screen (list, selection bar, search field). */}
      <LinkSelectionBar folderOf={folderOf} kindOf={kindOf} />
      {/* Touch screens: start an idea from the field's start. */}
      <NewIdeaButton
        compact={barCompact}
        instant={barInstant}
        onFocusIn={() => expandBar({ instant: true })}
      />
      <LinkOmnibox
        compact={barCompact}
        instant={barInstant}
        onFocusIn={(fromPointer) => expandBar({ instant: !fromPointer })}
        value={query}
        onChange={setQuery}
        onSave={saveFromField}
        canSave={Boolean(saveUrl) || pastedUrls.length > 0}
        onAddFiles={
          uploadsEnabled ? () => uploadInputRef.current?.click() : undefined
        }
        placeholder={
          folderId
            ? // A phone's field has room for the folder or the hint, not both.
              `Search ${folderPlaceholderName(currentFolder?.name)}${isPhone ? "" : " or paste a link"}`
            : "Search or paste a link"
        }
      />
    </>
  );
}

/**
 * The folder's name in the search field's placeholder, or "this folder" when
 * it's too long to fit beside "or paste a link" on a phone (names run to 60
 * characters, and a placeholder can't truncate in the middle).
 */
function folderPlaceholderName(name: string | undefined): string {
  return name && name.length <= 20 ? name : "this folder";
}
