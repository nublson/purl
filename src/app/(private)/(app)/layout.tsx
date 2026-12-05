import Header from "@/components/header";
import { SentryUser } from "@/components/sentry-user";
import { CurrentUserProvider } from "@/contexts/current-user-context";
import { FoldersProvider } from "@/contexts/folders-context";
import { LinkViewProvider } from "@/contexts/link-view-context";
import { LinksSyncProvider } from "@/contexts/links-sync-context";
import { getEnabledProviders } from "@/lib/auth-providers";
import { ideasEnabledFor } from "@/lib/ideas-access";
import { listFoldersForUser } from "@/lib/folders";
import { getLayoutForUser } from "@/lib/link-view-store";
import { getSessionUser } from "@/lib/session";
import { uploadsEnabled } from "@/lib/uploads";
import { getUsageSummaryForUser } from "@/lib/usage-summary";
import { redirect } from "next/navigation";

export default async function AppShellLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // `getSessionUser` is request-deduplicated (React `cache()`), so calling it
  // here too doesn't add a second lookup on top of `HeaderActions`' own call
  // (in header.tsx) — it just lets us seed `FoldersProvider` (which wraps both
  // the header's folder selector/save menu and the page) with the folder list
  // up front, so
  // `useCurrentFolder()` is correct on the very first render instead of
  // racing the provider's own client-side fetch (see folders-context.tsx).
  const user = await getSessionUser();
  // The sign-in check for every app page: the proxy only looks for a
  // session cookie (an optimistic check), so an expired or forged one
  // lands here and goes back to the landing page.
  if (!user) redirect("/");
  const [initialFolders, usageSummary, layout] = await Promise.all([
    listFoldersForUser(user.id),
    getUsageSummaryForUser(user.id),
    getLayoutForUser(user.id),
  ]);

  // Wraps header and page: the folder selector's counts and the usage meter
  // follow link changes made in the list, and vice versa.
  // The user (and what this deployment offers them) for the header and the
  // page alike: the page's upload entry points read `uploadsEnabled`.
  return (
    <CurrentUserProvider
      user={user}
      enabledProviders={getEnabledProviders()}
      uploadsEnabled={uploadsEnabled()}
      ideasEnabled={ideasEnabledFor(user.id)}
    >
      <SentryUser userId={user.id} />
      <LinksSyncProvider>
        <FoldersProvider
          initialFolders={initialFolders}
          initialTotalLinks={usageSummary.saves.used}
        >
          {/* The layout (rows or grid, folder tags), saved on the account:
              the user menu changes it, the pages render with it. */}
          <LinkViewProvider initialLayout={layout}>
            <Header />
            <main className="flex flex-1 flex-col items-center justify-start overflow-y-auto px-4 pt-4 md:px-0">
              {children}
            </main>
          </LinkViewProvider>
        </FoldersProvider>
      </LinksSyncProvider>
    </CurrentUserProvider>
  );
}
