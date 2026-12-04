/** Common ccTLD second-level suffixes where registrable domain is three labels. */
const MULTI_PART_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "net.uk",
  "com.au",
  "net.au",
  "org.au",
  "edu.au",
  "co.jp",
  "ne.jp",
  "or.jp",
  "co.nz",
  "co.kr",
  "com.br",
  "com.mx",
  "co.in",
  "com.sg",
  "com.hk",
]);

function stripWww(hostname: string): string {
  return hostname.startsWith("www.") ? hostname.slice(4) : hostname;
}

/** Returns the registrable domain (eTLD+1), e.g. cdn.prod.website-files.com → website-files.com */
export function formatDomain(hostname: string): string {
  const trimmed = hostname.trim();
  const host = stripWww(trimmed.toLowerCase());
  if (!host.includes(".")) return trimmed;

  const parts = host.split(".");
  if (parts.length <= 2) return host;

  const lastTwo = `${parts.at(-2)}.${parts.at(-1)}`;
  if (MULTI_PART_SUFFIXES.has(lastTwo)) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

export function getUrlDomain(url: string): string {
  try {
    return formatDomain(new URL(url).hostname);
  } catch {
    return url;
  }
}

const MS_PER_DAY = 86_400_000;

// Building an Intl.DateTimeFormat is comparatively expensive; grouping can
// call this for up to 1000 links per request, so the day-parts formatter is
// cached per zone instead of rebuilt per call.
const dayPartsFormatters = new Map<string, Intl.DateTimeFormat>();

function getDayPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = dayPartsFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    dayPartsFormatters.set(timeZone, formatter);
  }
  return formatter;
}

// The month name is always rendered in UTC (see getDateGroupLabel), so one
// formatter covers every call.
const monthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  timeZone: "UTC",
});

/** Returns the integer day index (UTC-based) of a date's calendar day in a given IANA time zone. */
function toCalendarDay(date: Date, timeZone: string): number {
  const parts = getDayPartsFormatter(timeZone).formatToParts(date);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const day = Number(parts.find((p) => p.type === "day")?.value);
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

/**
 * Builds a labeler that reuses the "today"/"this week" reference points
 * across many calls, instead of recomputing them per date. Used by
 * `groupLinksByDate` so grouping up to 1000 links only computes `now`'s
 * calendar day and the start of this week once.
 */
export function createDateGroupLabeler(
  now: Date,
  timeZone: string,
): (date: Date) => string {
  const today = toCalendarDay(now, timeZone);
  const todayDate = new Date(today * MS_PER_DAY);
  const todayDow = todayDate.getUTCDay();
  const todayYear = todayDate.getUTCFullYear();
  const mondayThisWeek = today - ((todayDow + 6) % 7);

  return (date: Date): string => {
    const day = toCalendarDay(date, timeZone);

    if (day >= today) return "Today";
    if (day === today - 1) return "Yesterday";
    if (day >= mondayThisWeek) return "This week";
    if (day >= mondayThisWeek - 7) return "Last week";

    const dayDate = new Date(day * MS_PER_DAY);
    const month = monthFormatter.format(dayDate);
    const year = dayDate.getUTCFullYear();

    return year === todayYear ? month : `${month} ${year}`;
  };
}

/**
 * Returns a time-zone-aware heading label for grouping links by date:
 * "Today", "Yesterday", "This week", "Last week", "<Month>" (current year),
 * or "<Month> <Year>" (earlier years). Weeks start Monday.
 *
 * Thin wrapper around `createDateGroupLabeler` for single-date callers (and
 * tests); grouping many dates at once should build one labeler and reuse it.
 */
export function getDateGroupLabel(
  date: Date,
  now: Date,
  timeZone: string,
): string {
  return createDateGroupLabeler(now, timeZone)(date);
}

const UPDATED_DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});

/** "October 3, 2026" for an ISO timestamp, in UTC so server and client agree. */
export function formatUpdatedDate(iso: string): string {
  return UPDATED_DATE_FORMAT.format(new Date(iso));
}

const EDITED_DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
const EDITED_DATE_YEAR_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/**
 * "Edited just now", "Edited 5m ago", "Edited 2h ago", "Edited 3d ago", then
 * "Edited Oct 3" (with the year when it isn't this one). Times are epoch ms.
 */
export function formatEditedAgo(updatedAt: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (seconds < 60) return "Edited just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Edited ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Edited ${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `Edited ${days}d ago`;
  const date = new Date(updatedAt);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return `Edited ${(sameYear ? EDITED_DATE_FORMAT : EDITED_DATE_YEAR_FORMAT).format(date)}`;
}

/**
 * An idea's second line in Home's list and grid, where a link shows its
 * domain: "Idea · edited 2h ago". Times are epoch ms.
 */
export function formatIdeaMeta(updatedAt: number, now: number): string {
  const edited = formatEditedAgo(updatedAt, now);
  return `Idea · e${edited.slice(1)}`;
}
