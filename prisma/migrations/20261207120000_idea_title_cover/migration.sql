-- Ideas get a typed title and a card cover.
--
-- 1. The cover columns (additive).
-- 2. A one-time move: each idea's first line becomes its title when it is
--    plain (a paragraph or heading of text nodes only, no links), non-empty
--    and at most 120 UTF-16 code units (the server's limit); that block and
--    the empty paragraphs before it leave the document, and the plain text
--    loses the same lines. Any other idea keeps its content and its current
--    (derived) title.
-- 3. The cover backfill, from the (possibly updated) first block.
--
-- "updatedAt" is never written (Prisma's @updatedAt is set by the client,
-- not by the database), so the feed's order and "edited" times stay.
-- This rewrites stored documents: back up production before releasing.

ALTER TABLE "ideas"
  ADD COLUMN "coverUrl" TEXT,
  ADD COLUMN "coverWidth" INTEGER,
  ADD COLUMN "coverHeight" INTEGER;

-- A paragraph with nothing but whitespace text in it.
CREATE FUNCTION pg_temp.idea_empty_paragraph(b jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT b->>'type' = 'paragraph' AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(b->'content') = 'array' THEN b->'content' ELSE '[]'::jsonb END
    ) c
    WHERE c->>'type' IS DISTINCT FROM 'text'
       OR btrim(regexp_replace(COALESCE(c->>'text', ''), '\s+', ' ', 'g')) <> ''
  )
$$;

-- Each idea's first block that isn't an empty paragraph, with its 0-based index.
CREATE FUNCTION pg_temp.idea_first_blocks()
RETURNS TABLE (id text, block jsonb, idx bigint)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT ON (i."id") i."id", b.value, b.ord - 1
  FROM "ideas" i,
    jsonb_array_elements(
      CASE WHEN jsonb_typeof(i."content"->'content') = 'array'
        THEN i."content"->'content' ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS b(value, ord)
  WHERE NOT pg_temp.idea_empty_paragraph(b.value)
  ORDER BY i."id", b.ord
$$;

WITH movable AS (
  SELECT f.id, f.idx,
    btrim(regexp_replace(string_agg(c->>'text', '' ORDER BY o), '\s+', ' ', 'g')) AS title
  FROM pg_temp.idea_first_blocks() f,
    jsonb_array_elements(
      CASE WHEN jsonb_typeof(f.block->'content') = 'array'
        THEN f.block->'content' ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS x(c, o)
  WHERE f.block->>'type' IN ('paragraph', 'heading')
  GROUP BY f.id, f.idx
  HAVING bool_and(
    c->>'type' = 'text'
    AND NOT COALESCE(c->'marks' @> '[{"type": "link"}]'::jsonb, false)
  )
)
UPDATE "ideas" AS i
SET
  "title" = m.title,
  "content" = jsonb_set(
    i."content",
    '{content}',
    (
      -- Nothing left: one empty paragraph, as the editor stores an empty idea.
      SELECT COALESCE(jsonb_agg(e.v ORDER BY e.o), '[{"type": "paragraph"}]'::jsonb)
      FROM jsonb_array_elements(i."content"->'content') WITH ORDINALITY AS e(v, o)
      WHERE e.o > m.idx + 1
    )
  ),
  -- The plain text loses the removed blocks' lines: one per block, plus
  -- each line break inside their text nodes (a text node can hold one).
  "text" = COALESCE(
    array_to_string(
      (string_to_array(i."text", E'\n'))[
        m.idx + 2 + (
          SELECT COALESCE(sum(
            length(c->>'text') - length(replace(c->>'text', E'\n', ''))
          ), 0)::integer
          FROM jsonb_array_elements(i."content"->'content') WITH ORDINALITY AS e(v, o),
            jsonb_array_elements(
              CASE WHEN jsonb_typeof(e.v->'content') = 'array'
                THEN e.v->'content' ELSE '[]'::jsonb END
            ) AS c
          WHERE e.o <= m.idx + 1
        ):
      ],
      E'\n'
    ),
    ''
  )
FROM movable m
WHERE i."id" = m.id
  AND m.title <> ''
  -- 120 UTF-16 code units, as the server counts (`title.length`): a
  -- character outside the BMP (most emoji) is two.
  AND char_length(m.title)
    + (SELECT count(*) FROM regexp_matches(m.title, '[\U00010000-\U0010FFFF]', 'g'))
    <= 120;

UPDATE "ideas" AS i
SET
  "coverUrl" = f.block->'attrs'->>'src',
  "coverWidth" = CASE
    WHEN f.block->'attrs'->>'width' ~ '^[0-9]{1,9}(\.[0-9]+)?$'
      AND (f.block->'attrs'->>'width')::numeric > 0
    THEN GREATEST(1, round((f.block->'attrs'->>'width')::numeric))::integer
  END,
  "coverHeight" = CASE
    WHEN f.block->'attrs'->>'height' ~ '^[0-9]{1,9}(\.[0-9]+)?$'
      AND (f.block->'attrs'->>'height')::numeric > 0
    THEN GREATEST(1, round((f.block->'attrs'->>'height')::numeric))::integer
  END
FROM pg_temp.idea_first_blocks() f
WHERE i."id" = f.id
  AND f.block->>'type' = 'image'
  AND f.block->'attrs'->>'src' ~ '^https?://';
