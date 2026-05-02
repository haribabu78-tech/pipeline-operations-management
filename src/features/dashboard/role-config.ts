import { Role } from "../../api/types";

export type Tone = "success" | "warning" | "critical" | "info" | "muted";

export interface KpiConfig {
  id: string;
  label: string;
  tone: Tone;
}

export interface ActionConfig {
  id: string;
  label: string;
  description: string;
  hotkey?: string;
  tone?: Tone;
}

export interface DashboardRoleConfig {
  role: Role;
  title: string;
  subtitle: string;
  path: string;
  navItems: Array<{ label: string; href: string }>;
  kpis: KpiConfig[];
  primaryActions: ActionConfig[];
  quickFabAction: ActionConfig;
}

export const rolePathMap: Record<Role, string> = {
  Owner: "/dashboard/owner",
  Admin: "/dashboard/admin",
  Telecaller: "/dashboard/telecaller",
  Cashier: "/dashboard/cashier",
  TrackMarshall: "/dashboard/track-marshall",
  Editor: "/dashboard/editor",
  Developer: "/dashboard/developer",
  Backend: "/dashboard/backend",
  ThirdParty: "/dashboard/third-party"
};

const baseNav = [
  { label: "Overview", href: "#" },
  { label: "Operations", href: "#" },
  { label: "Performance", href: "#" }
];

export const roleConfig: Record<Role, DashboardRoleConfig> = {
  Owner: {
    role: "Owner",
    title: "Owner Command Center",
    subtitle: "Cross-department governance and strategic control.",
    path: rolePathMap.Owner,
    navItems: baseNav,
    kpis: [
      { id: "totalLeads", label: "Total Leads", tone: "info" },
      { id: "activeShifts", label: "Active Shifts", tone: "success" },
      { id: "revenueToday", label: "Revenue Today", tone: "warning" },
      { id: "activeSessions", label: "Active Sessions", tone: "critical" }
    ],
    primaryActions: [
      { id: "governance", label: "Governance Review", description: "Review cross-team escalations", hotkey: "G" },
      { id: "workspace", label: "Create Workspace", description: "Spin up operational workspace", hotkey: "W" },
      { id: "audit", label: "Audit Sweep", description: "Inspect recent critical actions", tone: "critical" },
      { id: "telecaller-performance", label: "Telecaller Performance", description: "View all telecaller details and analytics", tone: "info" }
    ],
    quickFabAction: { id: "owner-audit", label: "Run Audit", description: "Quick governance sweep" }
  },
  Admin: {
    role: "Admin",
    title: "Admin Operations Hub",
    subtitle: "Execution oversight, staffing, and workflow control.",
    path: rolePathMap.Admin,
    navItems: baseNav,
    kpis: [
      { id: "pendingLeads", label: "Pending Leads", tone: "warning" },
      { id: "shiftCompliance", label: "Shift Compliance", tone: "success" },
      { id: "refundRequests", label: "Refund Requests", tone: "critical" },
      { id: "overdueTasks", label: "Overdue Tasks", tone: "critical" }
    ],
    primaryActions: [
      { id: "user-create", label: "Create User", description: "Provision an invite-only account", hotkey: "U" },
      { id: "lead-rebalance", label: "Lead Rebalance", description: "Redistribute lead load", hotkey: "L" },
      { id: "approve-refund", label: "Approve Refund", description: "Resolve pending refund queue", tone: "warning" },
      { id: "telecaller-performance", label: "Telecaller Performance", description: "View all telecaller details and analytics", tone: "info" }
    ],
    quickFabAction: { id: "admin-user", label: "New User", description: "Fast user provisioning" }
  },
  Telecaller: {
    role: "Telecaller",
    title: "Telecaller Execution Board",
    subtitle: "Lead claiming, callback discipline, and conversion velocity.",
    path: rolePathMap.Telecaller,
    navItems: baseNav,
    kpis: [
      { id: "myBookings", label: "My Bookings", tone: "info" },
      { id: "myBookedAmount", label: "My Booked Amount", tone: "success" },
      { id: "myTargetProgress", label: "My Monthly Target", tone: "warning" },
      { id: "myEstimatedIncentive", label: "My Estimated Incentive", tone: "critical" }
    ],
    primaryActions: [
      { id: "claim-lead", label: "Claim Lead", description: "Pull next lead from pool", hotkey: "C" },
      { id: "submit-feedback", label: "Submit Feedback", description: "Log interaction outcome", hotkey: "F" },
      { id: "start-shift", label: "Shift Control", description: "Start, break, and end shift", tone: "info" }
    ],
    quickFabAction: { id: "telecaller-claim", label: "Claim", description: "Grab next lead now" }
  },
  Cashier: {
    role: "Cashier",
    title: "Cashier POS Deck",
    subtitle: "Billing throughput, reconciliation, and payment mix.",
    path: rolePathMap.Cashier,
    navItems: baseNav,
    kpis: [
      { id: "transactionsToday", label: "Transactions Today", tone: "info" },
      { id: "revenueToday", label: "Revenue Today", tone: "success" },
      { id: "refundsToday", label: "Refunds Today", tone: "warning" },
      { id: "averageInvoice", label: "Average Invoice", tone: "muted" }
    ],
    primaryActions: [
      { id: "new-transaction", label: "New Transaction", description: "Open POS transaction", hotkey: "N" },
      { id: "refund", label: "Process Refund", description: "Issue partial/full refund", tone: "warning" },
      { id: "reconcile", label: "Reconcile Shift", description: "Close day cash position", hotkey: "R" }
    ],
    quickFabAction: { id: "cashier-pos", label: "POS", description: "Open quick transaction" }
  },
  TrackMarshall: {
    role: "TrackMarshall",
    title: "Track Marshall Live Board",
    subtitle: "Track safety, kart utilization, and session throughput.",
    path: rolePathMap.TrackMarshall,
    navItems: baseNav,
    kpis: [
      { id: "availableKarts", label: "Available Karts", tone: "success" },
      { id: "activeSessions", label: "Active Sessions", tone: "info" },
      { id: "queueSize", label: "Queue Size", tone: "warning" },
      { id: "openIncidents", label: "Open Incidents", tone: "critical" }
    ],
    primaryActions: [
      { id: "create-session", label: "Create Session", description: "Schedule next run", hotkey: "S" },
      { id: "update-kart", label: "Update Kart", description: "Set availability or maintenance", hotkey: "K" },
      { id: "incident", label: "Log Incident", description: "Capture safety event", tone: "critical" }
    ],
    quickFabAction: { id: "track-session", label: "Session", description: "Start session flow" }
  },
  Editor: {
    role: "Editor",
    title: "Editor Production Desk",
    subtitle: "Task throughput, media workflow, and delivery quality.",
    path: rolePathMap.Editor,
    navItems: baseNav,
    kpis: [
      { id: "assignedTasks", label: "Assigned Tasks", tone: "info" },
      { id: "dueToday", label: "Due Today", tone: "warning" },
      { id: "blockedTasks", label: "Blocked Tasks", tone: "critical" },
      { id: "storageUsage", label: "Storage Usage", tone: "muted" }
    ],
    primaryActions: [
      { id: "upload", label: "Upload Asset", description: "Attach media to task", hotkey: "U" },
      { id: "task-update", label: "Update Task", description: "Move status and comment", hotkey: "T" },
      { id: "handoff", label: "Mark Review Ready", description: "Submit for stakeholder review", tone: "success" }
    ],
    quickFabAction: { id: "editor-upload", label: "Upload", description: "Add media asset" }
  },
  Developer: {
    role: "Developer",
    title: "Developer Reliability Console",
    subtitle: "System health, incident cadence, and release safety.",
    path: rolePathMap.Developer,
    navItems: baseNav,
    kpis: [
      { id: "apiHealth", label: "API Health", tone: "success" },
      { id: "errorCount", label: "Error Count", tone: "critical" },
      { id: "latencyBand", label: "Latency Band", tone: "warning" },
      { id: "failedJobs", label: "Failed Jobs", tone: "info" }
    ],
    primaryActions: [
      { id: "inspect-logs", label: "Inspect Logs", description: "Review recent audit/error stream", hotkey: "I" },
      { id: "release-check", label: "Release Check", description: "Validate deploy readiness", hotkey: "R" },
      { id: "incident-review", label: "Incident Review", description: "Close unresolved incidents", tone: "critical" }
    ],
    quickFabAction: { id: "dev-logs", label: "Logs", description: "Open recent signals" }
  },
  Backend: {
    role: "Backend",
    title: "Backend Reliability Console",
    subtitle: "API stability, database integrity, and service observability.",
    path: rolePathMap.Backend,
    navItems: baseNav,
    kpis: [
      { id: "apiHealth", label: "API Health", tone: "success" },
      { id: "errorCount", label: "Error Count", tone: "critical" },
      { id: "latencyBand", label: "Latency Band", tone: "warning" },
      { id: "failedJobs", label: "Failed Jobs", tone: "info" }
    ],
    primaryActions: [
      { id: "inspect-logs", label: "Inspect Logs", description: "Review API and backend diagnostics", hotkey: "I" },
      { id: "release-check", label: "Release Check", description: "Validate backend deploy readiness", hotkey: "R" },
      { id: "incident-review", label: "Incident Review", description: "Resolve production incidents", tone: "critical" }
    ],
    quickFabAction: { id: "dev-logs", label: "Logs", description: "Open backend signals" }
  },
  ThirdParty: {
    role: "ThirdParty",
    title: "Third Party Operations Console",
    subtitle: "External partner visibility for operational and reporting workflows.",
    path: rolePathMap.ThirdParty,
    navItems: baseNav,
    kpis: [
      { id: "apiHealth", label: "API Health", tone: "success" },
      { id: "errorCount", label: "Error Count", tone: "critical" },
      { id: "latencyBand", label: "Latency Band", tone: "warning" },
      { id: "failedJobs", label: "Failed Jobs", tone: "info" }
    ],
    primaryActions: [
      { id: "inspect-logs", label: "Inspect Logs", description: "Review partner-facing telemetry", hotkey: "I" },
      { id: "release-check", label: "Release Check", description: "Validate integration readiness", hotkey: "R" },
      { id: "incident-review", label: "Incident Review", description: "Track external incident status", tone: "critical" }
    ],
    quickFabAction: { id: "dev-logs", label: "Logs", description: "Open partner signals" }
  }
};

export const getRoleConfig = (role: Role): DashboardRoleConfig => roleConfig[role];
