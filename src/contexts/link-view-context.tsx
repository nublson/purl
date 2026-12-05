"use client";

import { useSetFolderView } from "@/hooks/use-folder-view";
import { useCurrentFolder } from "@/hooks/use-folders";
import {
  effectiveView,
  viewTarget,
  type LayoutPrefs,
  type LinkView,
  type StartPage,
} from "@/lib/link-view";
import { usePathname } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

type LinkViewContextValue = {
  view: LinkView;
  /** Switches at once, then saves on the account; switches back if that fails. */
  setView: (view: LinkView) => void;
  /** True after a switch in this page (not on load): the new layout fades in. */
  switched: boolean;
  /** Whether Home tags each link with its folder. */
  folderTags: boolean;
  /** Turns folder tags on or off at once, then saves; reverts if that fails. */
  setFolderTags: (on: boolean) => void;
  /** Whether video pearls play in the grid while in view (off: on hover only). */
  playVideos: boolean;
  setPlayVideos: (on: boolean) => void;
  /** What opening the app shows: Home, or a new idea (Ideas users only). */
  startPage: StartPage;
  setStartPage: (page: StartPage) => void;
  /** False in the landing demo: changes show at once and are never saved. */
  persist: boolean;
  /** Marks a switch made on this page, so the new layout fades in. */
  markSwitched: () => void;
};

/** What `useLinkView()` returns: the account settings, resolved for the page. */
export type LinkViewState = Omit<LinkViewContextValue, "markSwitched"> & {
  /** The account's view: Home's, and every folder's that follows it. */
  accountView: LinkView;
  /**
   * On a folder page, its own view (`null`: follows the account view);
   * `undefined` everywhere else.
   */
  folderView: LinkView | null | undefined;
};

const LinkViewContext = React.createContext<LinkViewContextValue | null>(null);

/** Saves a layout change on the account; throws when it didn't save. */
async function saveLayout(change: Partial<LayoutPrefs>) {
  const res = await fetch("/api/user/layout", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  if (!res.ok) throw new Error(`Failed to save the layout (${res.status})`);
}

/**
 * One layout setting, shown at once and saved in the background. Saves go
 * one at a time, always the latest choice: a quick back-and-forth can't
 * leave an older value on the account (two requests landing out of
 * order). A failed save goes back to what the account last confirmed.
 */
function useSavedSetting<K extends keyof LayoutPrefs>(
  key: K,
  initial: LayoutPrefs[K],
  failMessage: (value: LayoutPrefs[K]) => string,
  persist: boolean,
) {
  const [value, setValue] = React.useState(initial);
  const latest = React.useRef(initial);
  const confirmed = React.useRef(initial);
  const saving = React.useRef(false);

  const flush = React.useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      while (latest.current !== confirmed.current) {
        const target = latest.current;
        try {
          await saveLayout({ [key]: target } as Partial<LayoutPrefs>);
          confirmed.current = target;
        } catch {
          // Back to what the account has; say which change didn't stick.
          latest.current = confirmed.current;
          setValue(confirmed.current);
          toast.error(failMessage(target));
          return;
        }
      }
    } finally {
      saving.current = false;
    }
  }, [key, failMessage]);

  const set = React.useCallback(
    (next: LayoutPrefs[K]) => {
      if (next === latest.current) return false;
      latest.current = next;
      setValue(next);
      if (persist) void flush();
      return true;
    },
    [flush, persist],
  );

  return [value, set] as const;
}

const viewFailed = () => "Unable to change the view. Try again.";
const tagsFailed = (on: boolean) =>
  on
    ? "Unable to show folder tags. Try again."
    : "Unable to hide folder tags. Try again.";
const videosFailed = (on: boolean) =>
  on
    ? "Unable to turn video playback on. Try again."
    : "Unable to turn video playback off. Try again.";
const startPageFailed = () => "Unable to change the start page. Try again.";

/**
 * The owner's layout settings (the view, rows or a grid of cards, and
 * Home's folder tags), seeded by the server from the account so the page
 * renders with them, no flash.
 */
export function LinkViewProvider({
  initialLayout,
  persist = true,
  children,
}: {
  initialLayout: LayoutPrefs;
  /** False (the landing demo): changes show at once and are never saved. */
  persist?: boolean;
  children: React.ReactNode;
}) {
  const [view, saveView] = useSavedSetting("view", initialLayout.view, viewFailed, persist);
  const [folderTags, setFolderTags] = useSavedSetting(
    "folderTags",
    initialLayout.folderTags,
    tagsFailed,
    persist,
  );
  const [playVideos, setPlayVideos] = useSavedSetting(
    "playVideos",
    initialLayout.playVideos,
    videosFailed,
    persist,
  );
  const [startPage, setStartPage] = useSavedSetting(
    "startPage",
    initialLayout.startPage,
    startPageFailed,
    persist,
  );
  const [switched, setSwitched] = React.useState(false);

  const setView = React.useCallback(
    (next: LinkView) => {
      if (saveView(next)) setSwitched(true);
    },
    [saveView],
  );

  const markSwitched = React.useCallback(() => setSwitched(true), []);

  const value = React.useMemo(
    () => ({
      markSwitched,
      view,
      setView,
      switched,
      folderTags,
      setFolderTags,
      playVideos,
      setPlayVideos,
      startPage,
      setStartPage,
      persist,
    }),
    [
      markSwitched,
      view,
      setView,
      switched,
      folderTags,
      setFolderTags,
      playVideos,
      setPlayVideos,
      startPage,
      setStartPage,
      persist,
    ],
  );
  return (
    <LinkViewContext.Provider value={value}>{children}</LinkViewContext.Provider>
  );
}

/**
 * "Play videos", where a provider may be missing (the shared folder page,
 * which has no account settings): on by default.
 */
export function usePlayVideos(): boolean {
  return React.useContext(LinkViewContext)?.playVideos ?? true;
}

/** Whether layout changes are saved (false in the landing demo); true without a provider. */
export function usePersistLayout(): boolean {
  return React.useContext(LinkViewContext)?.persist ?? true;
}

/**
 * The layout for the page it's called from: on Home the account's view; on a
 * folder page that folder's own view, else the account's (`effectiveView`).
 * `setView` changes the account's view on Home and the folder's on a folder
 * page.
 */
export function useLinkView(): LinkViewState {
  const value = React.useContext(LinkViewContext);
  if (!value) throw new Error("useLinkView needs a LinkViewProvider");
  const {
    markSwitched,
    view: accountView,
    setView: setAccountView,
    switched,
    folderTags,
    setFolderTags,
    playVideos,
    setPlayVideos,
    startPage,
    setStartPage,
    persist,
  } = value;
  const folder = useCurrentFolder();
  const target = viewTarget(folder !== null, usePathname());
  const setFolderView = useSetFolderView(persist);
  const folderView = folder ? folder.view : undefined;
  const view = effectiveView(folderView, accountView);

  const setView = React.useCallback(
    (next: LinkView) => {
      if (target === "none") return;
      if (!folder) {
        setAccountView(next);
        return;
      }
      if (next !== view) markSwitched();
      setFolderView(folder, next);
    },
    [target, folder, view, setAccountView, setFolderView, markSwitched],
  );


  return React.useMemo(
    () => ({
      view,
      accountView,
      folderView,
      setView,
      switched,
      folderTags,
      setFolderTags,
      playVideos,
      setPlayVideos,
      startPage,
      setStartPage,
      persist,
    }),
    [
      view,
      accountView,
      folderView,
      setView,
      switched,
      folderTags,
      setFolderTags,
      playVideos,
      setPlayVideos,
      startPage,
      setStartPage,
      persist,
    ],
  );
}
