import { adminApi } from "../../api/admin";
import { billingApi } from "../../api/billing";
import { leadsApi } from "../../api/leads";
import { telecallerPerformanceApi } from "../../api/telecaller-performance";
import { tasksApi } from "../../api/tasks";
import { trackApi } from "../../api/track";
import { usersApi } from "../../api/users";
import { Role } from "../../api/types";

export interface DashboardFeedItem {
  id: string;
  title: string;
  detail: string;
  tone: "success" | "warning" | "critical" | "info" | "muted";
}

export interface DashboardSnapshot {
  kpiValues: Record<string, string>;
  activity: DashboardFeedItem[];
  alerts: DashboardFeedItem[];
}

interface DashboardInput {
  role: Role;
  token: string;
  userId: string;
}

const safe = async <T>(promise: Promise<T>, fallback: T): Promise<T> => {
  try {
    return await promise;
  } catch {
    return fallback;
  }
};

const isSameDay = (isoDate: string, now: Date): boolean => {
  const date = new Date(isoDate);
  return (
    date.getUTCFullYear() === now.getUTCFullYear() &&
    date.getUTCMonth() === now.getUTCMonth() &&
    date.getUTCDate() === now.getUTCDate()
  );
};

const percentage = (value: number): string => `${Math.max(0, Math.min(100, Math.round(value)))}%`;
const currency = (value: number): string => `INR ${Math.round(value).toLocaleString("en-IN")}`;

export const loadDashboardData = async ({ role, token, userId }: DashboardInput): Promise<DashboardSnapshot> => {
  const now = new Date();
  const monthKey = telecallerPerformanceApi.getCurrentMonthKey();

  const [
    leadResult,
    userResult,
    auditResult,
    transactionResult,
    kartResult,
    sessionResult,
    incidentResult,
    workspaceResult,
    taskResult,
    telecallerPerformanceResult
  ] =
    await Promise.all([
      safe(leadsApi.list(token), { leads: [] }),
      safe(usersApi.list(token), { users: [] }),
      safe(adminApi.listAuditLogs(token, 12), { logs: [] }),
      safe(billingApi.listTransactions(token), { transactions: [] }),
      safe(trackApi.listKarts(token), { karts: [] }),
      safe(trackApi.listSessions(token), { sessions: [] }),
      safe(trackApi.listIncidents(token), { incidents: [] }),
      safe(tasksApi.listWorkspaces(token), { workspaces: [] }),
      safe(tasksApi.listTasks(token), { tasks: [] }),
      role === "Telecaller"
        ? safe(telecallerPerformanceApi.listPerformance({ monthKey, telecallerIds: [userId] }), { performance: [] })
        : Promise.resolve({ performance: [] })
    ]);

  const leads = leadResult.leads;
  const users = userResult.users;
  const logs = auditResult.logs;
  const transactions = transactionResult.transactions;
  const karts = kartResult.karts;
  const sessions = sessionResult.sessions;
  const incidents = incidentResult.incidents;
  const workspaces = workspaceResult.workspaces;
  const tasks = taskResult.tasks;
  const telecallerPerformance = telecallerPerformanceResult.performance[0] ?? null;

  const todayTransactions = transactions.filter((item) => isSameDay(item.transactionDate, now));
  const revenueToday = todayTransactions.reduce((sum, item) => sum + item.totalAmount, 0);
  const refundsToday = todayTransactions.filter((item) => item.refundStatus !== "None").length;
  const averageInvoice = todayTransactions.length > 0 ? revenueToday / todayTransactions.length : 0;

  const pendingLeads = leads.filter((item) => item.status === "Pending");
  const assignedLeads = leads.filter((item) => item.assignedTo === userId);
  const completedLeads = leads.filter((item) => item.status === "Completed");
  const callbackLeads = leads.filter((item) => item.status === "Callback");
  const conversionRate = leads.length > 0 ? (completedLeads.length / leads.length) * 100 : 0;

  const activeSessions = sessions.filter((item) => item.status === "Active");
  const openIncidents = incidents.filter((item) => item.status !== "Resolved");
  const availableKarts = karts.filter((item) => item.status === "Available");

  const myTasks = tasks.filter((item) => item.assignedTo === userId);
  const blockedTasks = tasks.filter((item) => item.status === "Blocked");
  const overdueTasks = tasks.filter(
    (item) => new Date(item.dueDate).getTime() < now.getTime() && item.status !== "Completed"
  );
  const dueToday = tasks.filter((item) => isSameDay(item.dueDate, now));

  const shiftStartToday = logs.filter((item) => item.action === "SHIFT_STARTED" && isSameDay(item.createdAt, now)).length;
  const shiftEndToday = logs.filter((item) => item.action === "SHIFT_ENDED" && isSameDay(item.createdAt, now)).length;
  const activeShifts = Math.max(0, shiftStartToday - shiftEndToday);
  const shiftCompliance = shiftStartToday > 0 ? (shiftEndToday / shiftStartToday) * 100 : 100;

  const recentActivity: DashboardFeedItem[] =
    logs.length > 0
      ? logs.slice(0, 6).map((log) => ({
          id: log.id,
          title: log.action.replaceAll("_", " "),
          detail: `${log.entityType} ${log.entityId.slice(0, 8)} • ${new Date(log.createdAt).toLocaleTimeString()}`,
          tone: log.action.includes("REFUND") || log.action.includes("INCIDENT") ? "warning" : "info"
        }))
      : [
          {
            id: "no-events",
            title: "No activity stream available",
            detail: "Audit logs are empty or restricted for this role.",
            tone: "muted"
          }
        ];

  const alerts: DashboardFeedItem[] = [];
  if (pendingLeads.length > 20) {
    alerts.push({
      id: "lead-backlog",
      title: "Pending lead backlog",
      detail: `${pendingLeads.length} leads are waiting for first response.`,
      tone: "warning"
    });
  }
  if (openIncidents.length > 0) {
    alerts.push({
      id: "open-incidents",
      title: "Safety incidents open",
      detail: `${openIncidents.length} incidents require review.`,
      tone: "critical"
    });
  }
  if (overdueTasks.length > 0) {
    alerts.push({
      id: "task-overdue",
      title: "Overdue tasks detected",
      detail: `${overdueTasks.length} tasks are beyond due date.`,
      tone: "warning"
    });
  }
  if (alerts.length === 0) {
    alerts.push({
      id: "all-clear",
      title: "Operations stable",
      detail: "No critical alerts in current dashboard scope.",
      tone: "success"
    });
  }

  const kpiByRole: Record<Role, Record<string, string>> = {
    Owner: {
      totalLeads: String(leads.length),
      activeShifts: String(activeShifts),
      revenueToday: currency(revenueToday),
      activeSessions: String(activeSessions.length)
    },
    Admin: {
      pendingLeads: String(pendingLeads.length),
      shiftCompliance: percentage(shiftCompliance),
      refundRequests: String(refundsToday),
      overdueTasks: String(overdueTasks.length)
    },
    Telecaller: {
      myBookings: String(telecallerPerformance?.bookingCount ?? 0),
      myBookedAmount: currency(telecallerPerformance?.bookedAmount ?? 0),
      myTargetProgress: telecallerPerformance?.hasPlan ? currency(telecallerPerformance.targetAmount) : "No target",
      myEstimatedIncentive: currency(telecallerPerformance?.estimatedIncentiveTotal ?? 0)
    },
    Cashier: {
      transactionsToday: String(todayTransactions.length),
      revenueToday: currency(revenueToday),
      refundsToday: String(refundsToday),
      averageInvoice: currency(averageInvoice)
    },
    TrackMarshall: {
      availableKarts: String(availableKarts.length),
      activeSessions: String(activeSessions.length),
      queueSize: String(pendingLeads.length),
      openIncidents: String(openIncidents.length)
    },
    Editor: {
      assignedTasks: String(myTasks.length),
      dueToday: String(dueToday.length),
      blockedTasks: String(blockedTasks.length),
      storageUsage: percentage(Math.min(100, tasks.length * 5))
    },
    Developer: {
      apiHealth: openIncidents.length === 0 ? "Healthy" : "Degraded",
      errorCount: String(openIncidents.length),
      latencyBand: openIncidents.length > 2 ? "Elevated" : "Nominal",
      failedJobs: String(alerts.filter((item) => item.tone === "critical").length)
    },
    Backend: {
      apiHealth: openIncidents.length === 0 ? "Healthy" : "Degraded",
      errorCount: String(openIncidents.length),
      latencyBand: openIncidents.length > 2 ? "Elevated" : "Nominal",
      failedJobs: String(alerts.filter((item) => item.tone === "critical").length)
    },
    ThirdParty: {
      apiHealth: openIncidents.length === 0 ? "Healthy" : "Degraded",
      errorCount: String(openIncidents.length),
      latencyBand: openIncidents.length > 2 ? "Elevated" : "Nominal",
      failedJobs: String(alerts.filter((item) => item.tone === "critical").length)
    }
  };

  // Auto-assign yesterday's bookings as feedback leads for Admin/Owner (fire-and-forget)
  if ((role === "Owner" || role === "Admin") && token) {
    leadsApi.autoAssignYesterdayBookingFeedbackLeads(userId).catch((err) => {
      console.error("Failed to auto-assign booking feedback leads:", err);
    });
  }

  return {
    kpiValues: {
      ...kpiByRole[role],
      _metaUsers: String(users.filter((user) => user.isActive).length),
      _metaWorkspaces: String(workspaces.length)
    },
    activity: recentActivity,
    alerts
  };
};
