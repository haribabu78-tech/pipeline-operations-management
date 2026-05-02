import { ModuleTab, Role, RoleTabPermission } from "../../api/types";

export interface ModuleTabDefinition {
  id: ModuleTab;
  label: string;
  path: string;
}

export const moduleTabs: ModuleTabDefinition[] = [
  { id: "Dashboard", label: "Dashboard", path: "/dashboard" },
  { id: "Leads", label: "Leads", path: "/leads/pool" },
  { id: "Shifts", label: "Shifts", path: "/shifts/my" },
  { id: "Billing", label: "Billing", path: "/billing/pos" },
  { id: "Bookings", label: "Bookings", path: "/bookings/create" },
  { id: "Activities", label: "Activities", path: "/activities/list" },
  { id: "Track", label: "Track", path: "/track/board" },
  { id: "Workspaces", label: "Workspaces", path: "/workspaces" },
  { id: "Files", label: "Files", path: "/files/library" },
  { id: "Reports", label: "Reports", path: "/reports/operations" },
  { id: "Admin", label: "Admin", path: "/admin/users" },
  { id: "Accounting", label: "Accounting", path: "/accounting/ledger" },
  { id: "Settings", label: "Settings", path: "/settings/profile" }
];

export const roleTabPermissions: RoleTabPermission[] = [
  {
    role: "Owner",
    tabs: ["Dashboard", "Leads", "Shifts", "Billing", "Bookings", "Activities", "Track", "Workspaces", "Tasks", "Files", "Reports", "Admin", "Accounting", "Settings"]
  },
  {
    role: "Admin",
    tabs: ["Dashboard", "Leads", "Shifts", "Billing", "Bookings", "Activities", "Track", "Workspaces", "Tasks", "Files", "Reports", "Admin", "Accounting", "Settings"]
  },
  {
    role: "Telecaller",
    tabs: ["Dashboard", "Leads", "Shifts", "Bookings", "Activities", "Workspaces", "Tasks", "Settings"]
  },
  {
    role: "Cashier",
    tabs: ["Dashboard", "Billing", "Bookings", "Activities", "Shifts", "Workspaces", "Settings"]
  },
  {
    role: "TrackMarshall",
    tabs: ["Dashboard", "Track", "Shifts", "Workspaces", "Settings"]
  },
  {
    role: "Editor",
    tabs: ["Dashboard", "Shifts", "Workspaces", "Tasks", "Files", "Settings"]
  },
  {
    role: "Developer",
    tabs: ["Dashboard", "Leads", "Shifts", "Billing", "Bookings", "Activities", "Track", "Workspaces", "Reports", "Admin", "Settings"]
  },
  {
    role: "Backend",
    tabs: ["Dashboard", "Leads", "Billing", "Bookings", "Activities", "Track", "Reports", "Admin", "Settings"]
  },
  {
    role: "ThirdParty",
    tabs: ["Dashboard", "Activities", "Accounting", "Settings"]
  }
];

const permissionMap = roleTabPermissions.reduce<Record<Role, ModuleTab[]>>((accumulator, entry) => {
  accumulator[entry.role] = entry.tabs;
  return accumulator;
}, {} as Record<Role, ModuleTab[]>);

const resolveTabPath = (role: Role, tab: ModuleTabDefinition): string => {
  if (tab.id === "Shifts" && (role === "Owner" || role === "Admin" || role === "Developer")) {
    return "/shifts/team";
  }
  if (tab.id === "Shifts" && role === "Editor") {
    return "/shifts/leave";
  }

  if (role !== "Developer" && role !== "Backend" && role !== "ThirdParty") {
    return tab.path;
  }

  if (tab.id === "Billing") {
    return "/billing/transactions";
  }
  if (tab.id === "Track") {
    return "/track/board";
  }
  if (tab.id === "Admin") {
    return "/admin/roles";
  }

  return tab.path;
};

export const getTabsForRole = (role: Role): ModuleTabDefinition[] =>
  moduleTabs
    .filter((tab) => permissionMap[role]?.includes(tab.id))
    .map((tab) => ({
      ...tab,
      path: resolveTabPath(role, tab)
    }));

export const canRoleAccessTab = (role: Role, tab: ModuleTab): boolean => permissionMap[role]?.includes(tab) ?? false;

export const getTabForPath = (pathname: string): ModuleTab => {
  if (pathname.startsWith("/dashboard")) return "Dashboard";
  if (pathname.startsWith("/leads")) return "Leads";
  if (pathname.startsWith("/shifts")) return "Shifts";
  if (pathname.startsWith("/billing")) return "Billing";
  if (pathname.startsWith("/bookings")) return "Bookings";
  if (pathname.startsWith("/activities")) return "Activities";
  if (pathname.startsWith("/track")) return "Track";
  if (pathname.startsWith("/workspaces")) return "Workspaces";
  if (pathname.startsWith("/tasks")) return "Tasks";
  if (pathname.startsWith("/files")) return "Files";
  if (pathname.startsWith("/reports")) return "Reports";
  if (pathname.startsWith("/admin")) return "Admin";
  if (pathname.startsWith("/accounting")) return "Accounting";
  return "Settings";
};
