import { cn } from "@/lib/utils";

/**
 * Six dots in two columns: the idea editor's block handle, as Notion draws
 * it (Reicon has no six-dot grip). Decorative; drawn in `currentColor`.
 */
export function BlockGrip({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 10 16" fill="currentColor" aria-hidden className={cn("h-4 w-2.5", className)}>
      {[3, 8, 13].map((cy) => (
        <g key={cy}>
          <circle cx="2.5" cy={cy} r="1.4" />
          <circle cx="7.5" cy={cy} r="1.4" />
        </g>
      ))}
    </svg>
  );
}
