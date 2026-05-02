import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { shiftsApi, ShiftRecord } from "../../api/shifts";
import { Role } from "../../api/types";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { DataTable } from "../../components/ui/DataTable";
import { FilterBar, FilterField } from "../../components/ui/FilterBar";
import { SummaryCards } from "../../components/ui/SummaryCards";
import { useAuth } from "../../features/auth/auth-context";
import LeaveDesk from "./shifts/LeaveDesk";

export type ShiftsView = "my" | "team" | "reports" | "leave";

const baseSubnav = [
  { label: "My Shift", to: "/shifts/my" },
  { label: "Team", to: "/shifts/team" },
  { label: "Reports", to: "/shifts/reports" },
  { label: "Leave", to: "/shifts/leave" }
];

const titleMap: Record<ShiftsView, string> = {
  my: "My Shift Control",
  team: "Team Shift Board",
  reports: "Shift Reports",
  leave: "Leave & Workforce Desk"
};

const subtitleMap: Record<ShiftsView, string> = {
  my: "Start, break, and end your active shift.",
  team: "Track active and completed shifts across staff.",
  reports: "Analyze shift throughput and active-hours output.",
  leave: "Apply leave and manage overtime, issues, and attendance."
};

const formatDateTime = (value: string | undefined) => (value ? new Date(value).toLocaleString() : "-");
const SHIFT_CONTROL_ROLES: Role[] = ["Telecaller", "Cashier", "TrackMarshall"];
const EMPLOYEE_SHIFT_ROLES: Role[] = ["Telecaller", "Cashier", "TrackMarshall", "Editor"];
const LEAVE_EMPLOYEE_ROLES: Role[] = ["Telecaller", "Cashier", "TrackMarshall", "Editor"];
const LEAVE_REVIEW_ROLES: Role[] = ["Owner", "Admin", "Developer"];
const TEAM_REPORT_ROLES: Role[] = ["Owner", "Admin", "Developer"];

const toMillis = (value: string | undefined): number | null => {
  if (!value) {
    return null;
  }
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
};

const getActiveDurationMs = (shift: ShiftRecord, nowMs: number): number => {
  const shiftStart = toMillis(shift.startTime);
  if (shiftStart === null) {
    return 0;
  }

  const shiftEndCandidate = shift.endTime ? toMillis(shift.endTime) : nowMs;
  if (shiftEndCandidate === null) {
    return 0;
  }
  const shiftEnd = Math.max(shiftStart, shiftEndCandidate);
  const totalShiftMs = Math.max(0, shiftEnd - shiftStart);

  const breakMs = shift.breaks.reduce((sum, item) => {
    const breakStart = toMillis(item.breakStart);
    const breakEndCandidate = item.breakEnd ? toMillis(item.breakEnd) : nowMs;
    if (breakStart === null || breakEndCandidate === null) {
      return sum;
    }
    const clampedStart = Math.max(shiftStart, breakStart);
    const clampedEnd = Math.min(shiftEnd, Math.max(clampedStart, breakEndCandidate));
    return sum + Math.max(0, clampedEnd - clampedStart);
  }, 0);

  return Math.max(0, totalShiftMs - breakMs);
};

const formatDuration = (durationMs: number): string => {
  const seconds = Math.max(0, Math.floor(durationMs / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return [hours, minutes, remainingSeconds].map((value) => String(value).padStart(2, "0")).join(":");
};

const ShiftsModule = ({ view }: { view: ShiftsView }) => {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [shifts, setShifts] = useState<ShiftRecord[]>([]);

  const token = session?.token;
  const canAccessMyShift = Boolean(session && SHIFT_CONTROL_ROLES.includes(session.user.role));
  const canAccessLeaveDesk = Boolean(
    session && (LEAVE_EMPLOYEE_ROLES.includes(session.user.role) || LEAVE_REVIEW_ROLES.includes(session.user.role))
  );
  const isEmployeeShiftRole = Boolean(session && EMPLOYEE_SHIFT_ROLES.includes(session.user.role));
  const canAccessTeamReports = Boolean(session && TEAM_REPORT_ROLES.includes(session.user.role));
  const subnav = useMemo(() => {
    if (!session) {
      return baseSubnav.filter((item) => item.to !== "/shifts/my");
    }
    return baseSubnav.filter((item) => {
      if (item.to === "/shifts/my") return canAccessMyShift;
      if (item.to === "/shifts/team" || item.to === "/shifts/reports") return canAccessTeamReports;
      if (item.to === "/shifts/leave") return canAccessLeaveDesk;
      return true;
    });
  }, [canAccessLeaveDesk, canAccessMyShift, canAccessTeamReports, session]);

  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const roleFilter = (searchParams.get("role") as Role | null) ?? "";
  const activeOnly = searchParams.get("activeOnly") === "true";

  const loadShifts = async () => {
    if (!token || !session) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const role =
        roleFilter && ["Telecaller", "Cashier", "TrackMarshall"].includes(roleFilter)
          ? (roleFilter as "Telecaller" | "Cashier" | "TrackMarshall")
          : undefined;
      const result = await shiftsApi.list(token, {
        from: from || undefined,
        to: to || undefined,
        role,
        userId: view === "my" ? session.user.id : undefined,
        activeOnly: view === "my" ? undefined : activeOnly ? true : undefined
      });
      setShifts(result.shifts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load shifts.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (view === "leave") {
      return;
    }
    void loadShifts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, view, session?.user.id, from, to, roleFilter, activeOnly]);

  const activeCount = shifts.filter((shift) => !shift.endTime).length;
  const completed = shifts.filter((shift) => typeof shift.totalActiveHours === "number");
  const averageHours =
    completed.length > 0
      ? completed.reduce((sum, shift) => sum + (shift.totalActiveHours ?? 0), 0) / completed.length
      : 0;

  const byRole = useMemo(
    () =>
      shifts.reduce<Record<string, number>>((accumulator, shift) => {
        accumulator[shift.role] = (accumulator[shift.role] ?? 0) + 1;
        return accumulator;
      }, {}),
    [shifts]
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const activeShift = useMemo(() => shifts.find((shift) => !shift.endTime), [shifts]);
  const hasOpenBreak = Boolean(activeShift?.breaks.some((item) => !item.breakEnd));
  const shiftStatus = activeShift ? (hasOpenBreak ? "On Break" : "Working") : "Shift Ended";
  const liveDurationMs = activeShift ? getActiveDurationMs(activeShift, nowMs) : 0;
  const showEmployeeTimer = view === "my" && isEmployeeShiftRole;

  useEffect(() => {
    if (!showEmployeeTimer || !activeShift) {
      return;
    }
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeShift, showEmployeeTimer]);

  const executeShiftAction = async (
    action: () => Promise<{ shift: ShiftRecord }>,
    successMessage: string
  ): Promise<void> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await action();
      setSuccess(successMessage);
      await loadShifts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Shift action failed.");
    } finally {
      setLoading(false);
    }
  };

  if (!session || !token) {
    return null;
  }
  if (view === "my" && !canAccessMyShift) {
    return <Navigate replace to={canAccessLeaveDesk ? "/shifts/leave" : "/shifts/team"} />;
  }
  if (view === "leave" && !canAccessLeaveDesk) {
    return <Navigate replace to="/shifts/team" />;
  }
  if ((view === "team" || view === "reports") && !canAccessTeamReports) {
    return <Navigate replace to={canAccessMyShift ? "/shifts/my" : canAccessLeaveDesk ? "/shifts/leave" : "/dashboard"} />;
  }

  return (
    <ModulePageLayout
      moduleTab="Shifts"
      title={titleMap[view]}
      subtitle={subtitleMap[view]}
      breadcrumbs={["Pipeline", "Shifts", titleMap[view]]}
      subnav={subnav}
    >
      {error ? <p className="mb-3 rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical">{error}</p> : null}
      {success ? <p className="mb-3 rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-sm text-success">{success}</p> : null}

      {view === "leave" ? (
        <LeaveDesk token={token} user={{ id: session.user.id, name: session.user.name, role: session.user.role }} />
      ) : (
        <>
          {showEmployeeTimer ? (
            <section className="mb-4 rounded-xl border border-border bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">Live Running Shift Timer</p>
                  <p className="text-3xl font-semibold tracking-[0.08em] text-foreground">{formatDuration(liveDurationMs)}</p>
                </div>
                <div
                  className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] ${
                    shiftStatus === "Working"
                      ? "border border-success/45 bg-success/10 text-success"
                      : shiftStatus === "On Break"
                      ? "border border-warning/45 bg-warning/10 text-warning"
                      : "border border-muted/45 bg-muted/10 text-muted"
                  }`}
                >
                  {shiftStatus}
                </div>
              </div>
            </section>
          ) : (
            <SummaryCards
              items={[
                { id: "active", label: "Active Shifts", value: String(activeCount), tone: "success" },
                { id: "total", label: "Total Shifts", value: String(shifts.length), tone: "info" },
                { id: "avg", label: "Avg Active Hours", value: averageHours.toFixed(2), tone: "warning" },
                {
                  id: "roles",
                  label: "Role Mix",
                  value: `${Object.keys(byRole).length} roles`,
                  tone: "muted"
                }
              ]}
            />
          )}

          {view === "my" ? (
            <div className="mb-4 flex flex-wrap gap-2 rounded-xl border border-border bg-surface p-3">
              <button
                type="button"
                onClick={() =>
                  void executeShiftAction(
                    () => shiftsApi.start(token, session.user.role as "Telecaller" | "Cashier" | "TrackMarshall"),
                    "Shift started"
                  )
                }
                className="ui-btn ui-btn-primary"
              >
                Start Shift
              </button>
              <button
                type="button"
                onClick={() => void executeShiftAction(() => shiftsApi.startBreak(token), "Break started")}
                className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-1.5 text-sm font-semibold text-warning"
              >
                Start Break
              </button>
              <button
                type="button"
                onClick={() => void executeShiftAction(() => shiftsApi.endBreak(token), "Break ended")}
                className="rounded-lg border border-info/45 bg-info/10 px-3 py-1.5 text-sm font-semibold text-info"
              >
                End Break
              </button>
              <button
                type="button"
                onClick={() => void executeShiftAction(() => shiftsApi.end(token), "Shift ended")}
                className="rounded-lg border border-critical/45 bg-critical/10 px-3 py-1.5 text-sm font-semibold text-critical"
              >
                End Shift
              </button>
              {LEAVE_EMPLOYEE_ROLES.includes(session.user.role) ? (
                <button type="button" onClick={() => navigate("/shifts/leave")} className="ui-btn ui-btn-info">
                  Leave
                </button>
              ) : null}
            </div>
          ) : (
            <FilterBar>
              <FilterField label="From">
                <input
                  className="ui-field min-h-10"
                  type="date"
                  value={from}
                  onChange={(event) => {
                    const next = new URLSearchParams(searchParams);
                    if (event.target.value) next.set("from", event.target.value);
                    else next.delete("from");
                    setSearchParams(next);
                  }}
                />
              </FilterField>
              <FilterField label="To">
                <input
                  className="ui-field min-h-10"
                  type="date"
                  value={to}
                  onChange={(event) => {
                    const next = new URLSearchParams(searchParams);
                    if (event.target.value) next.set("to", event.target.value);
                    else next.delete("to");
                    setSearchParams(next);
                  }}
                />
              </FilterField>
              <FilterField label="Role">
                <select
                  className="ui-field min-h-10"
                  value={roleFilter}
                  onChange={(event) => {
                    const next = new URLSearchParams(searchParams);
                    if (event.target.value) next.set("role", event.target.value);
                    else next.delete("role");
                    setSearchParams(next);
                  }}
                >
                  <option value="">All</option>
                  <option value="Telecaller">Telecaller</option>
                  <option value="Cashier">Cashier</option>
                  <option value="TrackMarshall">Track Marshall</option>
                </select>
              </FilterField>
              <label className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                <input
                  type="checkbox"
                  checked={activeOnly}
                  onChange={(event) => {
                    const next = new URLSearchParams(searchParams);
                    if (event.target.checked) next.set("activeOnly", "true");
                    else next.delete("activeOnly");
                    setSearchParams(next);
                  }}
                />
                Active only
              </label>
            </FilterBar>
          )}

          <DataTable
            columns={[
              {
                key: "shiftDate",
                header: "Shift Date",
                render: (shift) => <span>{shift.shiftDate}</span>
              },
              {
                key: "userId",
                header: "User",
                render: (shift) => <span className="font-mono text-xs">{shift.userId.slice(0, 8)}</span>
              },
              { key: "role", header: "Role", render: (shift) => shift.role },
              { key: "start", header: "Start", render: (shift) => formatDateTime(shift.startTime) },
              { key: "end", header: "End", render: (shift) => formatDateTime(shift.endTime) },
              {
                key: "hours",
                header: "Active Hours",
                render: (shift) => (typeof shift.totalActiveHours === "number" ? shift.totalActiveHours.toFixed(2) : "-")
              }
            ]}
            rows={shifts}
            rowKey={(shift) => shift.id}
            emptyMessage={loading ? "Loading shifts..." : "No shifts found for selected filters."}
          />
        </>
      )}
    </ModulePageLayout>
  );
};

export default ShiftsModule;

