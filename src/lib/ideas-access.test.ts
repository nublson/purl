import { afterEach, describe, expect, it, vi } from "vitest";

import { ideasEnabledFor } from "@/lib/ideas-access";

describe("ideasEnabledFor", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is off for everyone when IDEAS_USER_IDS is unset", () => {
    vi.stubEnv("IDEAS_USER_IDS", undefined);
    expect(ideasEnabledFor("u1")).toBe(false);
  });

  it("is off when IDEAS_USER_IDS is empty", () => {
    vi.stubEnv("IDEAS_USER_IDS", "");
    expect(ideasEnabledFor("u1")).toBe(false);
  });

  it("allows only the listed ids, ignoring spaces", () => {
    vi.stubEnv("IDEAS_USER_IDS", "u1, u2");
    expect(ideasEnabledFor("u1")).toBe(true);
    expect(ideasEnabledFor("u2")).toBe(true);
    expect(ideasEnabledFor("u3")).toBe(false);
  });

  it("allows everyone with *", () => {
    vi.stubEnv("IDEAS_USER_IDS", "*");
    expect(ideasEnabledFor("anyone")).toBe(true);
  });
});
