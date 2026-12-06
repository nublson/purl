/**
 * The static pages whose content lives in Notion (`src/lib/notion.ts`): each
 * row's `slug` in the "Purl Pages" database and where it's served. API and
 * MCP live under /docs because /api is the API routes' namespace. `footer`:
 * linked from the landing footer (the rest are found through search and the
 * sitemap). Plain data, so the proxy and client components can import it.
 */
export const STATIC_PAGES = [
  { slug: "faq", path: "/faq", label: "FAQ", footer: true },
  { slug: "api", path: "/docs/api", label: "API", footer: true },
  { slug: "mcp", path: "/docs/mcp", label: "MCP", footer: true },
  { slug: "support", path: "/support", label: "Support", footer: true },
  { slug: "privacy", path: "/privacy", label: "Privacy", footer: true },
  { slug: "terms", path: "/terms", label: "Terms", footer: true },
  {
    slug: "pocket-alternative",
    path: "/pocket-alternative",
    label: "Moving from Pocket",
    footer: false,
  },
] as const;

export type StaticPageSlug = (typeof STATIC_PAGES)[number]["slug"];
