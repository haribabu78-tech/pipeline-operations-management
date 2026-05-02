import { beforeEach, describe, expect, it } from "vitest";
import { buildTaskModuleUsers, dedupeTaskStatuses, readWorkspaceCustomStatuses, readWorkspaceFavorites } from "../../../src/features/tasks/task-module-utils";
import type { LoginResponse, UserRecord } from "../../../src/api/types";

describe("task module utils", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("dedupes statuses case-insensitively and trims spacing", () => {
    expect(dedupeTaskStatuses([" Todo ", "Todo", "InProgress", "inprogress", "Blocked"])).toEqual([
      "Todo",
      "InProgress",
      "Blocked"
    ]);
  });

  it("reads custom statuses from storage safely", () => {
    localStorage.setItem("pipeline-workspace-custom-statuses:board-1", JSON.stringify(["QA Review", " qa review ", "Done"]));

    expect(readWorkspaceCustomStatuses("board-1")).toEqual(["QA Review", "Done"]);
  });

  it("reads workspace favorites with fallback", () => {
    localStorage.setItem("pipeline-workspace-favorites", JSON.stringify({ "board-1": true }));

    expect(readWorkspaceFavorites()).toEqual({ "board-1": true });
  });

  it("builds a session fallback user when the user list is empty", () => {
    const session: LoginResponse = {
      token: "token-1",
      user: {
        id: "user-1",
        name: "Owner User",
        email: "owner@example.com",
        role: "Owner",
        workspaceIds: ["board-1"],
        mustChangePassword: false
      }
    };

    const users = buildTaskModuleUsers(session, []);
    expect(users).toEqual([
      expect.objectContaining({
        id: "user-1",
        name: "Owner User",
        email: "owner@example.com"
      })
    ]);
  });

  it("prefers fetched users when they are available", () => {
    const fetchedUsers: UserRecord[] = [
      {
        id: "user-2",
        name: "Agent",
        email: "agent@example.com",
        role: "Telecaller",
        isActive: true
      }
    ];

    expect(buildTaskModuleUsers(null, fetchedUsers)).toBe(fetchedUsers);
  });
});
