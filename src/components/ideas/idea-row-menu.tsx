"use client";

import { AlertDialogWrapper } from "@/components/alert-dialog-wrapper";
import { DropdownWrapper } from "@/components/dropdown-wrapper";
import { Typography } from "@/components/typography";
import { AlertDialogCancel, AlertDialogFooter } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { clearDraft, draftKey } from "@/lib/idea-draft";
import type { IdeaSummary } from "@/lib/ideas-shared";
import { cn } from "@/lib/utils";
import * as React from "react";
import { MoreH, Trash2 } from "reicon-react";

const DELETE_FAILED_MESSAGE = "Couldn't delete this idea. Try again.";

/**
 * An idea row's `⋯` menu: "Delete idea", which asks first. Deleting an idea
 * never touches the links or folders it mentions.
 */
export function IdeaRowMenu({
  idea,
  onDeleted,
  onOpenChange,
  className,
}: {
  idea: IdeaSummary;
  onDeleted: (id: string) => void;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const name = idea.title ?? "Untitled idea";
  // The dialog opens once the menu has closed and focus is back on its
  // trigger, so the dialog returns focus there (as the folder menu does).
  const wantsConfirm = React.useRef(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleDelete() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/ideas/${encodeURIComponent(idea.id)}`, {
        method: "DELETE",
      });
      // Already gone (another tab or device): the row leaves all the same.
      if (!res.ok && res.status !== 404) throw new Error(String(res.status));
      clearDraft(draftKey(idea.id));
      setConfirmOpen(false);
      onDeleted(idea.id);
    } catch {
      setError(DELETE_FAILED_MESSAGE);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <DropdownWrapper
        onOpenChange={onOpenChange}
        align="end"
        className="w-48"
        onCloseAutoFocus={() => {
          if (!wantsConfirm.current) return;
          wantsConfirm.current = false;
          setError(null);
          setConfirmOpen(true);
        }}
        trigger={
          <Button
            aria-label={`Open menu for ${name}`}
            variant="ghost"
            size="icon-sm"
            // A 44px hit area around the 32px button.
            className={cn(
              "relative cursor-pointer text-muted-foreground after:absolute after:-inset-1.5",
              className,
            )}
          >
            <MoreH />
          </Button>
        }
      >
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            wantsConfirm.current = true;
          }}
        >
          <Trash2 />
          Delete idea
        </DropdownMenuItem>
      </DropdownWrapper>
      <AlertDialogWrapper
        open={confirmOpen}
        onOpenChange={(next) => {
          if (pending) return;
          setConfirmOpen(next);
        }}
        title="Delete idea?"
        description={`“${name}” will be deleted. The links and folders it mentions stay saved.`}
        className="sm:max-w-md"
        content={
          <div className="flex flex-col gap-4 px-6">
            {error ? (
              <Typography
                component="p"
                size="small"
                role="alert"
                className="text-destructive"
              >
                {error}
              </Typography>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => void handleDelete()}
              >
                {pending ? "Deleting…" : "Delete idea"}
              </Button>
            </AlertDialogFooter>
          </div>
        }
      />
    </>
  );
}
