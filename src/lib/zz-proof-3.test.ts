import { expect, test } from "vitest";

// Proof 3: a deliberately failing test. This branch is never merged.
test("deliberately fails", () => {
  expect(1).toBe(2);
});
