import { describe, expect, it } from "vitest";
import { sendsOnEnter } from "../ui/src/keys.ts";

describe("Discussion text boxes", () => {
  it("send on Enter, add a line on Shift+Enter, and let an input method confirm its text", () => {
    expect(sendsOnEnter({ key: "Enter", shiftKey: false, isComposing: false })).toBe(true);
    expect(sendsOnEnter({ key: "Enter", shiftKey: true, isComposing: false })).toBe(false);
    expect(sendsOnEnter({ key: "Enter", shiftKey: false, isComposing: true })).toBe(false);
    expect(sendsOnEnter({ key: "a", shiftKey: false, isComposing: false })).toBe(false);
  });
});
