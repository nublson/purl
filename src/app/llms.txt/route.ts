import { buildLlmsTxt } from "@/lib/product-facts";

// A route rather than a file in public/, so the facts and the page list come
// from the same source as the home page's JSON-LD and Markdown.
export function GET() {
  return new Response(buildLlmsTxt(process.env.BASE_URL as string), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
