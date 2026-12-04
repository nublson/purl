"use client";

import dynamic from "next/dynamic";

export type {
  IdeaEditorHandle,
  IdeaEditorProps,
} from "@/components/ideas/idea-editor";

/**
 * The idea editor, loaded on the client only: Tiptap and ProseMirror stay
 * out of the first-load bundle and out of the server render. Holds the
 * editor's minimum height while its chunk loads.
 */
export const IdeaEditorLazy = dynamic(
  () => import("@/components/ideas/idea-editor"),
  {
    ssr: false,
    loading: () => <div className="min-h-40" aria-hidden />,
  },
);
