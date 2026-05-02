import { describe, expect, it } from "vitest";
import { resolveAsyncErrorMessage } from "../../../src/features/shared/useAsyncAction";

describe("useAsyncAction helpers", () => {
  it("returns the error message when the thrown value is an Error", () => {
    expect(resolveAsyncErrorMessage(new Error("Request failed."), "Fallback")).toBe("Request failed.");
  });

  it("falls back to the provided message for unknown error shapes", () => {
    expect(resolveAsyncErrorMessage("bad-response", "Fallback")).toBe("Fallback");
  });
});
