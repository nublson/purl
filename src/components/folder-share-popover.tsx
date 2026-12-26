"use client";

import { useIsDemo } from "@/contexts/demo-mode-context";
import { useLinkView } from "@/contexts/link-view-context";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useSetFolderView } from "@/hooks/use-folder-view";
import { useCurrentFolder, useFolderActions } from "@/hooks/use-folders";
import type { FolderSummary } from "@/lib/folders";
import { haptic } from "@/lib/haptics";
import { publicFolderPath } from "@/lib/public-folder-path";
import { cn } from "@/lib/utils";
import { Check, Copy3, Globe, Lock } from "reicon-react";
import * as React from "react";
import { toast } from "sonner";
import { HapticTarget } from "./haptic-target";
import { Typography } from "./typography";
import { Button } from "./ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "./ui/popover";
import { Separator } from "./ui/separator";
import { Switch } from "./ui/switch";
import { ViewToggle } from "./view-toggle";

/** How long the copy button shows its check. */
const COPIED_MS = 1500;

/** Icon cross-fade (scale 0.25→1, opacity 0→1, blur 4px→0). */
const ICON_SWAP =
  "transition-[opacity,scale,filter] duration-200 ease-[cubic-bezier(0.2,0,0,1)]";
const ICON_IN = "scale-100 opacity-100 blur-0";
const ICON_OUT =
  "scale-25 opacity-0 blur-[4px] motion-reduce:scale-100 motion-reduce:blur-none";

/**
 * The header's Share button on a folder page (lock when private, globe when
 * public) and its popover: a Public switch and the folder's public link
 * (`/@username/slug`) with a copy button. The link only works while the
 * folder is public, so copying is off until then.
 */
export function FolderSharePopover() {
  const folder = useCurrentFolder();
  const { user } = useCurrentUser();
  const { updateFolder } = useFolderActions();
  // The demo's folder is shown as shared and can't be changed.
  const isDemo = useIsDemo();
  const [saving, setSaving] = React.useState(false);
  // Shown right away; the server's answer (or a failure) settles it.
  const [optimistic, setOptimistic] = React.useState<boolean | null>(null);
  const [copied, setCopied] = React.useState(false);
  const copiedTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const switchId = React.useId();

  React.useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  if (!folder || !user) return null;
  const isPublic = isDemo || (optimistic ?? folder.isPublic);
  const path = publicFolderPath(user.username, folder.slug);

  async function setPublic(next: boolean) {
    if (!folder) return;
    setOptimistic(next);
    setSaving(true);
    const result = await updateFolder(
      folder.id,
      { isPublic: next },
      { quiet: true },
    );
    setSaving(false);
    setOptimistic(null);
    if (!result.ok) toast.error(result.error);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
    } catch {
      toast.error("Unable to copy the link. Select it and copy it instead.");
      return;
    }
    // Android: a success only once it's copied (iOS ticks on the tap).
    haptic("success");
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_MS);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          // Icon only, a 32px square like the header's Add button. Private:
          // the lock (ghost), named for the action ("Share"). Public: the
          // globe (filled), named for the state, so a shared folder reads
          // as shared at a glance.
          variant={isPublic ? "secondary" : "ghost"}
          size="icon-sm"
          aria-label={isPublic ? "Public, sharing settings" : "Share"}
          aria-haspopup="dialog"
          // A popover opens on release (menus open on press), so the press
          // answers with a tint. No scale: the popover is placed against it.
          className={cn(
            "cursor-pointer",
            isPublic
              ? "active:bg-secondary/80"
              : // Quiet like the + beside it; black is for the shared state.
                "text-muted-foreground active:bg-muted dark:active:bg-muted/50",
          )}
        >
          {/* Lock and globe cross-fade (same recipe as the copy button). */}
          <span className="relative flex size-4">
            <Lock
              aria-hidden
              className={cn(ICON_SWAP, isPublic ? ICON_OUT : ICON_IN)}
            />
            <Globe
              aria-hidden
              className={cn(
                "absolute inset-0",
                ICON_SWAP,
                isPublic ? ICON_IN : ICON_OUT,
              )}
            />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-80 gap-0 p-0">
        <PopoverHeader className="gap-1 p-4 pb-3">
          <PopoverTitle>Visibility</PopoverTitle>
          <PopoverDescription>
            Anyone with the link can see this folder and its links.
          </PopoverDescription>
        </PopoverHeader>
        <div className="px-4">
          <Separator />
        </div>
        <div className="flex flex-col gap-3 p-4">
          <FolderViewRow folder={folder} />
          <div className="flex items-center justify-between gap-4">
            <Typography
              component="span"
              size="small"
              className="text-foreground"
            >
              <label htmlFor={switchId}>Public</label>
            </Typography>
            <Switch
              id={switchId}
              checked={isPublic}
              disabled={saving || isDemo}
              onCheckedChange={(next) => void setPublic(next)}
            />
          </div>
          <div
            className="flex h-10 items-center gap-2 rounded-md border bg-input/30 ps-3 pe-1"
          >
            <Typography
              component="span"
              size="small"
              className={cn(
                "flex min-w-0 flex-1 select-all transition-colors duration-150",
                isPublic && "text-foreground",
              )}
            >
              {/* Origin without the scheme, like the design: purl.live/@you/folder.
                  Truncated in the middle: the host and username give way
                  first, so the folder's slug (what differs between links)
                  stays in view. */}
              <span className="min-w-0 truncate">
                <HostPrefix />
                {path.slice(0, path.lastIndexOf("/"))}
              </span>
              <span className="max-w-1/2 shrink-0 truncate">
                {path.slice(path.lastIndexOf("/"))}
              </span>
            </Typography>
            <Button
              variant="ghost"
              size="icon-sm"
              // Only once sharing is saved: the switch moves right away, but
              // the link works only after the server confirms.
              disabled={(!isDemo && !folder.isPublic) || saving}
              aria-label={copied ? "Link copied" : "Copy link"}
              onClick={() => void copyLink()}
              // Concentric with the field: its radius minus the 4px inset.
              className="relative cursor-pointer rounded-[calc(var(--radius-md)-4px)] text-muted-foreground"
            >
              {/* Cross-fade: both icons stay mounted. */}
              <Copy3
                aria-hidden
                className={cn(ICON_SWAP, copied ? ICON_OUT : ICON_IN)}
              />
              <Check
                aria-hidden
                className={cn("absolute", ICON_SWAP, copied ? ICON_IN : ICON_OUT)}
              />
              <HapticTarget />
            </Button>
          </div>
          <span aria-live="polite" className="sr-only">
            {copied ? "Link copied" : ""}
          </span>
        </div>

      </PopoverContent>
    </Popover>
  );
}

/**
 * The shared page's default view (list or grid): what visitors first see.
 * Its own setting (`sharedView`), apart from the owner's view of the folder
 * (the user menu's), which it follows until one is picked here.
 */
function FolderViewRow({ folder }: { folder: FolderSummary }) {
  const { view: ownerView, persist } = useLinkView();
  const setSharedView = useSetFolderView(persist, "sharedView");
  const isDemo = useIsDemo();
  const labelId = React.useId();
  const view = folder.sharedView ?? ownerView;
  return (
    <div className="flex items-center justify-between gap-4" data-cy="share-view">
      <Typography component="span" size="small" className="text-foreground">
        <span id={labelId}>Default view</span>
      </Typography>
      <ViewToggle
        view={view}
        compact={false}
        disabled={isDemo}
        labelledBy={labelId}
        onChange={(next) => {
          if (next !== view) setSharedView(folder, next);
        }}
      />
    </div>
  );
}

/** The page's host (e.g. `purl.live`), read after mount. */
function HostPrefix() {
  const host = React.useSyncExternalStore(
    () => () => {},
    () => window.location.host,
    () => "",
  );
  return <>{host}</>;
}
