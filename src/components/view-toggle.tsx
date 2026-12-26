"use client";

import type { LinkView } from "@/lib/link-view";
import { Grid, List3 } from "reicon-react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

const OPTIONS = [
  { value: "list", label: "List view", Icon: List3 },
  { value: "grid", label: "Grid view", Icon: Grid },
] as const;

/**
 * The shared folder page's List / Grid switch: two toggle buttons in one outlined
 * segmented control, the current view filled (`aria-pressed`). On phones and in
 * windows under 400px, where the header is short of room (a folder's name
 * would shrink to its emoji), one button instead, showing
 * and naming the other view ("Switch to grid view"). Both are rendered and
 * CSS picks one (`phone:` and `max-[25rem]:`), so the server's HTML is right on
 * first paint. (Owners switch in the header: `HeaderViewToggle`, or a
 * folder's Share popover, which uses this with `compact={false}`.)
 */
export function ViewToggle({
  view,
  onChange,
  compact = true,
  disabled = false,
  labelledBy,
  describedBy,
}: {
  view: LinkView;
  onChange: (view: LinkView) => void;
  /** On phones and narrow windows, one button naming the other view (the header's room). */
  compact?: boolean;
  disabled?: boolean;
  /** The group's visible label (else it's named "View"). */
  labelledBy?: string;
  describedBy?: string;
}) {
  const other = OPTIONS.find((option) => option.value !== view)!;
  return (
    <>
      {compact && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Switch to ${other.value} view`}
          className="hidden shrink-0 cursor-pointer phone:inline-flex max-[25rem]:inline-flex"
          onClick={() => onChange(other.value)}
        >
          <other.Icon />
        </Button>
      )}
      {/* One segmented control, so the pair reads as a single switch
          among the header's icons: 32px tall like them (1px border, 2px
          in, 26px buttons), corners concentric (10px out, 7px in). */}
      <div
        role="group"
        aria-label={labelledBy ? undefined : "View"}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={cn(
          "flex shrink-0 items-center gap-0.5 rounded-[10px] border border-border p-0.5",
          compact && "phone:hidden max-[25rem]:hidden",
        )}
      >
        {OPTIONS.map(({ value, label, Icon }) => {
          const active = view === value;
          return (
            <Button
              key={value}
              variant={active ? "secondary" : "ghost"}
              size="icon-sm"
              aria-label={label}
              aria-pressed={active}
              disabled={disabled}
              data-cy={`link-view-${value}`}
              className={cn(
                "size-6.5 cursor-pointer rounded-[7px]",
                !active && "text-muted-foreground",
              )}
              onClick={() => onChange(value)}
            >
              <Icon />
            </Button>
          );
        })}
      </div>
    </>
  );
}
