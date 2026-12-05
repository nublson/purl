import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdKeyboard, takeHeldKeyboard } from "./keyboard-handoff";

type FakeInput = {
  value: string;
  style: Record<string, string>;
  dataset: Record<string, string>;
  setAttribute: () => void;
  focus: () => void;
  blur: () => void;
  remove: () => void;
};

let inputs: FakeInput[];

beforeEach(() => {
  vi.useFakeTimers();
  inputs = [];
  vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("document", {
    activeElement: null,
    body: { append: () => {} },
    createElement: () => {
      const input: FakeInput = {
        value: "",
        style: {},
        dataset: {},
        setAttribute: () => {},
        focus: () => {},
        blur: () => {},
        remove: () => {},
      };
      inputs.push(input);
      return input;
    },
  });
});

afterEach(() => {
  takeHeldKeyboard();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("keyboard handoff", () => {
  it("hands over what was typed into the held field", () => {
    holdKeyboard();
    inputs[0].value = "Hello";
    expect(takeHeldKeyboard()).toBe("Hello");
    expect(takeHeldKeyboard()).toBe("");
  });

  it("keeps typing from a field the timeout removed", () => {
    holdKeyboard();
    inputs[0].value = "Early words";
    vi.advanceTimersByTime(5000);
    expect(takeHeldKeyboard()).toBe("Early words");
  });

  it("keeps typing from a field a newer hold replaced", () => {
    holdKeyboard();
    inputs[0].value = "One ";
    holdKeyboard();
    inputs[1].value = "two";
    expect(takeHeldKeyboard()).toBe("One two");
  });
});
