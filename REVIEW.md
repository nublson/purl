# Review instructions

You are reviewing a pull request on Purl, a link saver where each user's links and folders are private unless they share a folder. You did not write this change. Find what would hurt a user; skip what CI already catches.

## What failure means here

Failure in this repo means one user sees, changes or deletes another user's links, files or private folders. Any finding that could lead there is **Important**, however unlikely it looks. So is data loss (a save, upload or edit that silently disappears) and a user's saved URLs, titles or notes reaching logs, Sentry or a third party.

## Evidence

A claim about behavior needs a file and a line as evidence, and the input or sequence of events that triggers it. If you can't point to the line, don't report it. If a bug is part of a pattern, say so and list every place, so every case gets fixed.

## Always check

- **Every new or changed API route and server action** checks the session or API key itself (`getSessionUser`, `getBrowserSessionUserId`, v1/MCP auth) and scopes every query by the user's id. `src/proxy.ts` only checks that a cookie exists, so it protects nothing.
- **Routing changes** (`src/proxy.ts`, anything under `src/app/(public)/`, `next.config.ts` rewrites): a new public path has a `publicRoutes` entry with the narrowest `match`, and no private page became reachable signed out. Public pages return only public fields, and a private item is indistinguishable from a missing one.
- **Any outbound request built from user input** goes through `safeFetch` (`src/lib/safe-outbound-fetch.ts`), never plain `fetch`.
- **`withCdnCache`** is never applied to a route that reads a session or API key.
- **Migrations** are additive: production is migrated before the new code deploys, while the old code still serves.
- **Secrets** never enter `next.config.ts` `env` or a `NEXT_PUBLIC_` variable.

## Problems that came back in past reviews

From the last 50 merged PRs (Nov–Dec 2026), each seen in at least two:

- **Late async results overwrite newer state.** A save, fetch or navigation that resolves after the user moved on and writes over what they did since (PRs #272, #281, #296, #297, #301). Check what happens if the response arrives late, after a second request, or after the component unmounted.
- **Client and server limits disagree.** The UI lets a user build a request the server rejects or crashes on: oversized selections, unbounded numbers, JSON bodies of the wrong shape answered with a 500 instead of a 400 (#281, #300).
- **Phone layouts hide controls.** A long title, right-to-left text or a short screen covers a button or pushes it offscreen, and e2e tests click a control phones never show (#263, #281, #296).
- **User data crossing a boundary.** Local drafts readable by the next account on the same device, saved domains sent to Sentry (#266, #281).

## Severity

- **Important**: breaks behavior, loses data, leaks data across users, or breaks a rule in "Always check".
- **Nit**: style, naming, wording, small refactors. Report five of those at most and summarize the rest as a count. Each nit costs a fix commit and another review round.

## Skip

`pnpm-lock.yaml`, `src/generated/prisma/**`, anything `pnpm lint`, `pnpm typecheck` or the tests already enforce, and `docs/agents/**` wording.

## Output

Post inline comments on the lines, then one summary comment: the Important count, the Nit count, and a one-line verdict. If you found nothing Important, say so plainly. Don't approve or request changes: a person decides the merge.
