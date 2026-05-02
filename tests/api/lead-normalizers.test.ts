import { describe, expect, it } from "vitest";
import {
  buildWebsiteApiUrl,
  parseSuperfoneEventRecords,
  parseSuperfoneInteraktControlsResponse,
  parseWebsiteRecentLoginRecords,
  parseWebsiteRecentLoginStats
} from "../../src/api/lead-normalizers";

describe("lead normalizers", () => {
  it("builds website api urls with branch override", () => {
    const url = buildWebsiteApiUrl({
      baseUrl: "https://example.com/api.php",
      apiKey: "key-1",
      password: "pass-1",
      defaultBranchId: "0",
      branchIdOverride: "2",
      transac: "get_recent_logins_count"
    });

    expect(url).toContain("branch=2");
    expect(url).toContain("branch_id=2");
    expect(url).toContain("transac=get_recent_logins_count");
  });

  it("parses website recent-login rows and stats with backward-compatible keys", () => {
    const payload = {
      recent_login_details: [
        {
          recent_login_id: "rl-1",
          customer_name: "Rahul",
          mobile: "9999999999",
          reg_source: "website",
          created_at: "2026-03-10T10:00:00.000Z"
        },
        {
          recent_login_id: "rl-2",
          customer_name: "Asha",
          mobile: "8888888888",
          interakt: 1,
          created_at: "2026-03-10T11:00:00.000Z"
        }
      ],
      recent_logins_count: 2,
      web_count: 1,
      interakt_count: 1
    };

    expect(parseWebsiteRecentLoginRecords(payload)).toEqual([
      expect.objectContaining({ id: "rl-1", source: "web" }),
      expect.objectContaining({ id: "rl-2", source: "interakt" })
    ]);
    expect(parseWebsiteRecentLoginStats(payload, 0)).toEqual({
      total: 2,
      web: 1,
      counter: 0,
      interakt: 1
    });
  });

  it("parses superfone events and interakt controls", () => {
    const eventPayload = {
      events: [
        {
          id: "sf-1",
          received_at: "2026-03-10T12:00:00.000Z",
          normalized: {
            event: "ALL_CALLS",
            cdr_phone: "9999999999",
            contact_first_name: "Rahul",
            staff_first_name: "Agent",
            staff_phone: "7777777777",
            cdr_call_type: "INBOUND",
            cdr_disposition: "ANSWER",
            contact_labels: [{ title: "VIP" }]
          }
        }
      ]
    };
    const controlsPayload = {
      controls: {
        base_enabled: true,
        runtime_enabled: false,
        configured: true,
        dispatch_allowed: false,
        template: "login_template"
      },
      generated_at: "2026-03-10T12:05:00.000Z"
    };

    expect(parseSuperfoneEventRecords(eventPayload)).toEqual([
      expect.objectContaining({
        id: "sf-1",
        event: "ALL_CALLS",
        callType: "INBOUND",
        disposition: "ANSWER",
        labelTitles: ["VIP"]
      })
    ]);
    expect(parseSuperfoneInteraktControlsResponse(controlsPayload, "interakt_status")).toEqual(
      expect.objectContaining({
        mode: "interakt_status",
        controls: expect.objectContaining({
          base_enabled: true,
          runtime_enabled: false,
          configured: true,
          dispatch_allowed: false,
          template: "login_template"
        })
      })
    );
  });
});
