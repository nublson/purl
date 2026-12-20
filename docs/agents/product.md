# Product: what Purl is and its limits

> Moved verbatim from CLAUDE.md on 2026-12-20 so it loads only when a task needs it. The code is the source of truth: when this disagrees with it, trust the code and fix this file.

## What is Purl

A calm place to save and share the links you find: a home for your "pearls". Users save URLs (web, PDF, YouTube, audio, images, video) and upload files (images, video, audio); Purl resolves metadata (title, favicon, description, thumbnail) and keeps them in one place. There is no AI layer: the in-app chat and the extraction/embeddings/semantic-search pipeline were removed. `/ai` and `/chat/*` redirect to `/home` via `redirects()` in `next.config.ts`.

No paid plans: every account gets the same **1,000-link cap** (`MAX_SAVED_LINKS` in `src/lib/limits.ts`, enforced by `assertCanSaveLink` in `src/lib/entitlements.ts`; API/MCP return `403` with `code: LIMIT_REACHED`, `feature: SAVE_LIMIT`), and the same **250 MB of storage** for uploaded files (`MAX_UPLOAD_BYTES_PER_ACCOUNT`, read through `getStorageCapForUser` and enforced by `assertCanStore` and `insertWithinSaveLimit`'s `bytes`; `feature: STORAGE_LIMIT`), at most 25 MB a file (`MAX_UPLOAD_FILE_BYTES`). See Media and uploads under Folders.
