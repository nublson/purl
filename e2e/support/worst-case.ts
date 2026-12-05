/**
 * Worst-case data for stress-testing the UI: realistic values at the limits
 * the backend accepts (link titles up to 500 characters, folder names up to
 * 60, descriptions up to 160, usernames up to 30, idea titles up to 120),
 * spread across rows the way real data is (one long title, one long domain,
 * one one-letter title, non-Latin text, emoji), never random filler.
 * `e2e/worst-case.spec.ts` seeds it and screenshots every surface.
 */

/** 60 characters: `MAX_FOLDER_NAME_LENGTH`. */
export const LONG_FOLDER_NAME =
  "Research for the Q3 Northwind onboarding redesign & interviews";

/** 160 characters: `MAX_FOLDER_DESCRIPTION_LENGTH`. */
export const LONG_FOLDER_DESCRIPTION =
  "Everything I collected while interviewing customers about the new onboarding: articles, recordings, competitor teardowns, and the notes from every single call.";

/** 30 characters: the longest username `USERNAME_PATTERN` accepts. */
export const LONG_USERNAME = "aleksandra-wisniewska-kowalczy";

/** No limit on the account name (it comes from the OAuth provider). */
export const LONG_ACCOUNT_NAME = "Aleksandra Wiśniewska-Kowalczyk";

export type WorstLink = {
  url: string;
  title: string;
  description?: string;
  contentType?: "WEB" | "YOUTUBE" | "PDF" | "AUDIO" | "IMAGE" | "VIDEO";
  thumbnail?: string;
  duration?: number;
  width?: number;
  height?: number;
};

/** Newest first, as the list shows them. */
export const WORST_LINKS: WorstLink[] = [
  {
    // A real long page title (articles and docs routinely run this long).
    url: "https://www.northwind-industries-holdings.example.com/blog/2026/10/how-we-rebuilt-onboarding",
    title:
      "How we rebuilt onboarding for 1,284 workspaces without breaking a single integration: a retrospective on six months of migrations, feature flags, and very long meetings",
    description:
      "A long retrospective about migrating every workspace to the new onboarding flow, written by the platform team after the launch.",
  },
  // The one-letter title (some sites' <title> is just their logo letter).
  { url: "https://x.example/", title: "X" },
  // Non-Latin script with tall diacritics.
  {
    url: "https://vnexpress.example/the-gioi",
    title: "Thế giới hôm nay: những điều cần biết về kinh tế Việt Nam năm 2026",
  },
  // Emoji-first, RTL text.
  { url: "https://news.example.sa/ar", title: "🚀 أخبار التقنية اليوم: إطلاق جديد" },
  // A URL with no title (scrape fell back to the domain).
  {
    url: "https://subdomain.with.many.labels.northwind-industries-holdings.example.com/",
    title: "subdomain.with.many.labels.northwind-industries-holdings.example.com",
  },
  // Long unbroken word.
  {
    url: "https://de.example/wort",
    title: "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft",
  },
  {
    url: "https://cdn.example.com/media/Interview-recording-with-the-customer-success-team-final-v12.mp3",
    title: "Interview recording with the customer success team final v12",
    contentType: "AUDIO",
    duration: 5 * 3600 + 12 * 60 + 7,
  },
];

/** Ideas: a 120-character first line, an untitled one, a short one. */
export const WORST_IDEAS: { text: string; title?: string | null }[] = [
  {
    text:
      "Lets start brainstorming a new layout for Home, I got some references at Build Something Now and a few from the designers\nWe should look at density and the grid first.",
  },
  { text: "", title: null },
  { text: "Hi" },
];
