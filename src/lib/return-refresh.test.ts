import { describe, expect, it } from "vitest";
import { createReturnTracker, RETURN_REFRESH_AFTER_MS } from "@/lib/return-refresh";

describe("createReturnTracker", () => {
  it("is due only after the threshold hidden", () => {
    const t = createReturnTracker();
    expect(t.visibilityChanged("hidden", 0)).toBe(false);
    expect(t.visibilityChanged("visible", RETURN_REFRESH_AFTER_MS - 1)).toBe(false);
    expect(t.visibilityChanged("hidden", 1_000)).toBe(false);
    expect(t.visibilityChanged("visible", 1_000 + RETURN_REFRESH_AFTER_MS)).toBe(true);
  });

  it("is never due without a hidden first, and resets after each return", () => {
    const t = createReturnTracker(10);
    expect(t.visibilityChanged("visible", 100)).toBe(false);
    t.visibilityChanged("hidden", 0);
    expect(t.visibilityChanged("visible", 50)).toBe(true);
    expect(t.visibilityChanged("visible", 500)).toBe(false);
  });
});
