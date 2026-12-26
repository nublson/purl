import { describe, expect, it } from "vitest";
import { nameInitial } from "./name-initial";

describe("nameInitial", () => {
  it.each([
    ["Jane Doe", "J"],
    ["dana", "D"],
    ["  Sam   Lee ", "S"],
    ["đặng Thị Ngọc Hân", "Đ"],
    ["王秀英", "王"],
    ["🦊 Fox", "🦊"],
    ["👩🏽‍💻 Priya", "👩🏽‍💻"],
  ])("%j shows %j", (name, initial) => {
    expect(nameInitial(name, "handle")).toBe(initial);
  });

  it("falls back to the username when the name is blank", () => {
    expect(nameInitial("   ", "jo")).toBe("J");
    expect(nameInitial(undefined, "jo")).toBe("J");
  });

  it("is empty with neither", () => {
    expect(nameInitial("", null)).toBe("");
  });
});
