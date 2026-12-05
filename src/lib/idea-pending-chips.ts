import { MENTION_NODE, type MentionAttrs } from "@/lib/ideas-shared";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Fragment, Slice } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import type { Mappable } from "@tiptap/pm/transform";

/**
 * Chips waiting on a link save or a file upload, by key: the key is the
 * page's own (never stored in the document) and the value the chip's
 * position, mapped through every transaction. A chip is found by its key,
 * never by its URL or label, so two pastes of one URL or two files with one
 * name each resolve their own chip. A chip deleted meanwhile loses its key.
 */
export type PendingChips = ReadonlyMap<string, number>;

type Meta = { add?: [string, number][]; remove?: string[] };

export const pendingChipsKey = new PluginKey<PendingChips>("ideaPendingChips");

/** A mention still waiting (`id: null`) sits at `pos`. */
export function isPendingChipAt(doc: PMNode, pos: number): boolean {
  if (pos < 0 || pos >= doc.content.size) return false;
  const node = doc.nodeAt(pos);
  return node?.type.name === MENTION_NODE && node.attrs.id === null;
}

/**
 * Each chip's position after `mapping`. A chip whose node was deleted (the
 * content right after its position went), or that is no longer a pending
 * mention there, is dropped.
 */
export function mapPendingChips(
  chips: PendingChips,
  mapping: Mappable,
  stillPending: (pos: number) => boolean,
): Map<string, number> {
  const next = new Map<string, number>();
  for (const [key, pos] of chips) {
    const result = mapping.mapResult(pos, 1);
    if (result.deletedAfter) continue;
    if (!stillPending(result.pos)) continue;
    next.set(key, result.pos);
  }
  return next;
}

export function pendingChipsPlugin(): Plugin<PendingChips> {
  return new Plugin<PendingChips>({
    key: pendingChipsKey,
    state: {
      init: () => new Map(),
      apply(tr, chips, _old, state) {
        const meta = tr.getMeta(pendingChipsKey) as Meta | undefined;
        if (!tr.docChanged && !meta) return chips;
        let next: Map<string, number> = tr.docChanged
          ? mapPendingChips(chips, tr.mapping, (pos) =>
              isPendingChipAt(state.doc, pos),
            )
          : new Map(chips);
        if (meta?.remove) for (const key of meta.remove) next.delete(key);
        if (meta?.add) {
          // Added positions are already in the new document's coordinates.
          for (const [key, pos] of meta.add) {
            if (isPendingChipAt(state.doc, pos)) next.set(key, pos);
          }
        }
        if (next.size === chips.size && [...next].every(([k, p]) => chips.get(k) === p)) {
          next = chips as Map<string, number>;
        }
        return next;
      },
    },
  });
}

export type PendingChip = {
  key: string;
  attrs: MentionAttrs & { id: null };
};

/**
 * A transaction putting `chips` at the selection (or at `at`), separated by
 * spaces, each tracked under its key. Null when there's nothing to insert.
 */
export function insertPendingChips(
  state: EditorState,
  chips: readonly PendingChip[],
  at?: number,
): Transaction | null {
  if (chips.length === 0) return null;
  const type = state.schema.nodes[MENTION_NODE];
  if (!type) return null;
  const tr = state.tr;
  if (at !== undefined) {
    const pos = Math.max(0, Math.min(at, tr.doc.content.size));
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos)));
  }
  const nodes: PMNode[] = [];
  chips.forEach((chip, i) => {
    if (i > 0) nodes.push(state.schema.text(" "));
    nodes.push(type.create(chip.attrs));
  });
  const { from, to } = tr.selection;
  const steps = tr.steps.length;
  tr.replaceSelection(new Slice(Fragment.from(nodes), 0, 0));
  // The inserted range: the old selection mapped through the replace only.
  const mapping = tr.mapping.slice(steps);
  const start = mapping.map(from, -1);
  const end = mapping.map(to, 1);
  const found: number[] = [];
  tr.doc.nodesBetween(start, end, (node, pos) => {
    if (node.type === type && node.attrs.id === null) found.push(pos);
  });
  const add: [string, number][] = [];
  chips.forEach((chip, i) => {
    if (found[i] !== undefined) add.push([chip.key, found[i]]);
  });
  tr.setMeta(pendingChipsKey, { add } satisfies Meta);
  return tr.scrollIntoView();
}

/** Where the chip under `key` is, or undefined when it's gone. */
export function pendingChipPos(state: EditorState, key: string): number | undefined {
  return pendingChipsKey.getState(state)?.get(key);
}

/**
 * A transaction that settles the chip under `key`: `with` an attrs patch
 * (the saved id and label), a node to put in its place (fallback text), or
 * null to remove it. It stops tracking the key and stays out of the undo
 * history, so Undo never brings a spinner back. Null when the chip is gone.
 */
export function settlePendingChip(
  state: EditorState,
  key: string,
  replacement: Partial<MentionAttrs> | PMNode | null,
): Transaction | null {
  const pos = pendingChipPos(state, key);
  if (pos === undefined || !isPendingChipAt(state.doc, pos)) return null;
  const node = state.doc.nodeAt(pos) as PMNode;
  const tr = state.tr;
  if (replacement === null) {
    tr.delete(pos, pos + node.nodeSize);
  } else if (isNode(replacement)) {
    tr.replaceWith(pos, pos + node.nodeSize, replacement);
  } else {
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...replacement });
  }
  tr.setMeta(pendingChipsKey, { remove: [key] } satisfies Meta);
  tr.setMeta("addToHistory", false);
  return tr;
}

function isNode(value: Partial<MentionAttrs> | PMNode): value is PMNode {
  return typeof (value as PMNode).nodeSize === "number" && "type" in value;
}
