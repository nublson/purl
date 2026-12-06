import type { Metadata } from "next";
import { Suspense } from "react";
import { DemoProvider } from "@/components/landing/demo-provider";
import { LandingDemo } from "@/components/landing/landing-demo";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingIntro } from "@/components/landing/landing-intro";
import { LandingHero } from "@/components/landing/landing-hero";
import { ProductPreview } from "@/components/landing/product-preview";
import { SignInErrorToast } from "@/components/sign-in-error-toast";
import { getSignInButtonProviders } from "@/lib/auth-providers";
import { getDemoFolders } from "@/lib/demo-folders";
import { PRODUCT_FACTS, PRODUCT_SUMMARY } from "@/lib/product-facts";

// Static (also set by the (public) layout; stated here so the page keeps it).
// The demo reads the `purl` account's public folders; refresh hourly.
export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = {
  title: { absolute: "Purl: save and share your links and files" },
  alternates: { canonical: "/" },
};

export default async function Home() {
  const providers = getSignInButtonProviders();
  // At build time (CI has no database) a failed read shows the still panel.
  // At runtime it throws, so a failed revalidation keeps serving the last
  // good page instead of caching the still one for an hour.
  const data = await getDemoFolders().catch((error: unknown) => {
    if (process.env.NEXT_PHASE !== "phase-production-build") throw error;
    console.error("Landing demo: could not read the demo folders", error);
    return null;
  });
  // Fixed here so the cached HTML and hydration label days the same way.
  const now = new Date().toISOString();
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Purl",
    url: process.env.BASE_URL,
    applicationCategory: "BrowserApplication",
    operatingSystem: "Web, Chrome",
    description: PRODUCT_SUMMARY,
    featureList: PRODUCT_FACTS,
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    sameAs: [
      "https://github.com/nublson/purl",
      process.env.NEXT_PUBLIC_CHROME_EXTENSION_URL,
    ].filter((url) => url?.startsWith("https://")),
    author: {
      "@type": "Person",
      name: "Nubelson Fernandes",
      url: "https://nublson.com",
    },
  }).replace(/</g, "\\u003c");

  return (
    <div className="wrapper-public flex w-full flex-1 flex-col overflow-x-clip px-4 md:px-6 lg:px-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd }}
      />
      <LandingIntro />
      <Suspense fallback={null}>
        <SignInErrorToast />
      </Suspense>
      <main className="flex w-full flex-1 flex-col items-center">
        <LandingHero providers={providers} />
        {/* The demo is someone's links, not what Purl is: the Markdown
            version for agents leaves it out (html-to-markdown). */}
        <div data-markdown="skip" className="contents">
          {data ? (
            <DemoProvider data={data}>
              <LandingDemo
                data={data}
                now={now}
                className="mt-12 sm:mt-16"
              />
            </DemoProvider>
          ) : (
            <ProductPreview className="mt-12 sm:mt-16" />
          )}
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
