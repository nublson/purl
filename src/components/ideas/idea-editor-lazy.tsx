"use client";

import dynamic from "next/dynamic";

export type {
  IdeaEditorHandle,
  IdeaEditorProps,
} from "@/components/ideas/idea-editor";

const loadIdeaEditor = () => import("@/components/ideas/idea-editor");

/**
 * Starts loading the editor's chunk ahead of New idea (near the button, or
 * once the page is idle), so the editor appears with the page instead of
 * after it. The same import as the editor's, so it's fetched once.
 */
export function preloadIdeaEditor(): void {
  void loadIdeaEditor().catch(() => {
    // A failed preload is retried by the editor's own load.
  });
}

/**
 * The idea editor, loaded on the client only: Tiptap and ProseMirror stay
 * out of the first-load bundle and out of the server render. Holds the
 * editor's minimum height while its chunk loads.
 */
export const IdeaEditorLazy = dynamic(
  loadIdeaEditor,
  {
    ssr: false,
    loading: () => <div className="min-h-48" aria-hidden />,
  },
);
