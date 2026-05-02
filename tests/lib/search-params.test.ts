import { describe, expect, it } from "vitest";
import { readClampedNumberSearchParam, readSearchParam, updateSearchParams } from "../../src/lib/search-params";

describe("search-params helpers", () => {
  it("reads trimmed search params with a fallback", () => {
    const params = new URLSearchParams({ status: "  Assigned  " });

    expect(readSearchParam(params, "status")).toBe("Assigned");
    expect(readSearchParam(params, "missing", "All")).toBe("All");
  });

  it("clamps numeric params to configured bounds", () => {
    const params = new URLSearchParams({ limit: "800" });

    expect(readClampedNumberSearchParam(params, "limit", 200, { min: 1, max: 500 })).toBe(500);
    expect(readClampedNumberSearchParam(new URLSearchParams({ limit: "-4" }), "limit", 200, { min: 1, max: 500 })).toBe(1);
    expect(readClampedNumberSearchParam(new URLSearchParams(), "limit", 200, { min: 1, max: 500 })).toBe(200);
  });

  it("sets and removes query values in a single patch", () => {
    const current = new URLSearchParams({ status: "Pending", q: "Lead" });
    const next = updateSearchParams(current, {
      status: "Assigned",
      q: "",
      source: "Website"
    });

    expect(next.get("status")).toBe("Assigned");
    expect(next.get("q")).toBeNull();
    expect(next.get("source")).toBe("Website");
  });
});
