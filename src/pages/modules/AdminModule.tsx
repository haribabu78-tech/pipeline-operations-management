import { FormEvent, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { adminApi } from "../../api/admin";
import { telecallerPerformanceApi } from "../../api/telecaller-performance";
import { vendorDetailsApi } from "../../api/vendor-details";
import { vendorRegistrationApi } from "../../api/vendor-registration";
import { usersApi } from "../../api/users";
import {
  NotificationSound,
  Role,
  TelecallerIncentiveSlab,
  TelecallerMonthlyPerformanceRecord,
  TelecallerMonthlyPlanRecord,
  UserRecord,
  VendorDetailsRecord,
  VendorRegistrationRecord
} from "../../api/types";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { DataTable } from "../../components/ui/DataTable";
import { DetailPanel } from "../../components/ui/DetailPanel";
import { FilterBar, FilterField } from "../../components/ui/FilterBar";
import { useAuth } from "../../features/auth/auth-context";

export type AdminView = "users" | "audit" | "roles" | "telecallers" | "vendors" | "registrations";

const subnav = [
  { label: "Telecallers", to: "/admin/telecallers" },
  { label: "Users", to: "/admin/users" },
  { label: "Audit", to: "/admin/audit" },
  { label: "Roles", to: "/admin/roles" },
  { label: "Vendor Forms", to: "/admin/vendors" },
  { label: "Vendor Requests", to: "/admin/registrations" }
];

const roleCapabilityRows: Array<{ role: Role; capabilities: string }> = [
  { role: "Owner", capabilities: "Full system access, user governance, analytics, settings" },
  { role: "Admin", capabilities: "Operational management, user provisioning, billing/lead oversight" },
  { role: "Telecaller", capabilities: "Lead claim, feedback, shift tracking, tasks" },
  { role: "Cashier", capabilities: "POS transactions, invoices, refunds, shift tracking" },
  { role: "TrackMarshall", capabilities: "Kart/session control, queue management, incidents, shifts" },
  { role: "Editor", capabilities: "Workspace tasks, media uploads, collaboration workflows" },
  { role: "Developer", capabilities: "Audit visibility, reporting, diagnostics and system oversight" },
  { role: "Backend", capabilities: "API/backend monitoring, logs, release checks, and system reliability" },
  { role: "ThirdParty", capabilities: "Partner-facing access to reports, operations visibility, and integration diagnostics" }
];

const roleOptions: Role[] = roleCapabilityRows.map((row) => row.role);
const adminManageableRoles: Role[] = ["Telecaller", "Cashier", "TrackMarshall", "Editor", "Developer", "Backend", "ThirdParty"];
const notificationSoundOptions: NotificationSound[] = ["soft", "chime", "bell", "off", "custom"];
const formatCurrency = (value: number): string => `INR ${Math.round(value || 0).toLocaleString("en-IN")}`;

interface UserEditDraft {
  name: string;
  username: string;
  email: string;
  phone: string;
  role: Role;
  isActive: boolean;
  workspaceIdsText: string;
  notificationSound: NotificationSound;
  browserPushEnabled: boolean;
  customSoundDataUrl: string;
}

interface UserManagementPolicy {
  canManage: boolean;
  canEditRole: boolean;
  canToggleStatus: boolean;
  canDelete: boolean;
  allowedRoles: Role[];
  summary: string;
}

interface TelecallerPlanDraftRow {
  id: string;
  thresholdPercent: string;
  perBookingAmount: string;
  monthlyBonusAmount: string;
}

interface TelecallerPlanEditDraft {
  telecallerId: string;
  monthKey: string;
  targetAmount: string;
  slabs: TelecallerPlanDraftRow[];
}

const buildUserEditDraft = (user: UserRecord): UserEditDraft => ({
  name: user.name,
  username: user.username ?? "",
  email: user.email,
  phone: user.phone ?? "",
  role: user.role,
  isActive: user.isActive,
  workspaceIdsText: (user.workspaceIds ?? []).join(", "),
  notificationSound: user.notificationSettings?.sound ?? "soft",
  browserPushEnabled: Boolean(user.notificationSettings?.browserPushEnabled),
  customSoundDataUrl: user.notificationSettings?.customSoundDataUrl ?? ""
});

const parseWorkspaceIds = (value: string): string[] =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter((item, index, items) => item.length > 0 && items.indexOf(item) === index);

const createPlanDraftRow = (slab?: TelecallerIncentiveSlab): TelecallerPlanDraftRow => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  thresholdPercent: slab ? String(slab.thresholdPercent) : "",
  perBookingAmount: slab ? String(slab.perBookingAmount) : "",
  monthlyBonusAmount: slab ? String(slab.monthlyBonusAmount) : ""
});

const buildTelecallerPlanDraft = (telecallerId: string, monthKey: string, plan?: TelecallerMonthlyPlanRecord | null): TelecallerPlanEditDraft => ({
  telecallerId,
  monthKey,
  targetAmount: plan ? String(plan.targetAmount) : "",
  slabs: plan && plan.slabs.length > 0 ? plan.slabs.map((slab) => createPlanDraftRow(slab)) : [createPlanDraftRow()]
});

const getUserManagementPolicy = (viewerRole: Role, viewerUserId: string, user: UserRecord): UserManagementPolicy => {
  if (viewerRole === "Owner") {
    const isSelf = viewerUserId === user.id;
    return {
      canManage: true,
      canEditRole: !isSelf,
      canToggleStatus: !isSelf,
      canDelete: !isSelf,
      allowedRoles: roleOptions,
      summary: isSelf
        ? "You can update your profile, workspace access, and notification preferences here. Role and status changes for your own account are blocked."
        : "Owner access: full editing is available for this account, including role, status, workspace access, and notification settings."
    };
  }

  if (viewerRole === "Admin") {
    const canManage = adminManageableRoles.includes(user.role);
    return {
      canManage,
      canEditRole: canManage,
      canToggleStatus: canManage,
      canDelete: canManage,
      allowedRoles: adminManageableRoles,
      summary: canManage
        ? "Admin access: full editing is available for operational roles. Owner and Admin accounts remain read-only."
        : "This is a privileged account. Only an Owner can edit or deactivate it."
    };
  }

  return {
    canManage: false,
    canEditRole: false,
    canToggleStatus: false,
    canDelete: false,
    allowedRoles: [],
    summary: "You do not have permission to manage this account."
  };
};

const AdminModule = ({ view }: { view: AdminView }) => {
  const { session } = useAuth();
  const token = session?.token;
  const currentUser = session?.user ?? null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [vendorForms, setVendorForms] = useState<VendorDetailsRecord[]>([]);
  const [vendorRegistrations, setVendorRegistrations] = useState<VendorRegistrationRecord[]>([]);
  const [regActionLoading, setRegActionLoading] = useState<string | null>(null);
  const [pendingApprovalId, setPendingApprovalId] = useState<string | null>(null);
  const [revenueShareInput, setRevenueShareInput] = useState("");
  const [pendingDeleteVendor, setPendingDeleteVendor] = useState<VendorDetailsRecord | null>(null);
  const [vendorDeleteLoading, setVendorDeleteLoading] = useState(false);
  const [logs, setLogs] = useState<Array<{ id: string; action: string; entityType: string; createdAt: string }>>([]);
  const [telecallerSearch, setTelecallerSearch] = useState("");
  const [debouncedTelecallerSearch, setDebouncedTelecallerSearch] = useState("");
  const [telecallerStatus, setTelecallerStatus] = useState<"Active" | "Inactive" | "">("");
  const [telecallerMonthKey, setTelecallerMonthKey] = useState(telecallerPerformanceApi.getCurrentMonthKey());
  const [telecallerMonthlyPlans, setTelecallerMonthlyPlans] = useState<TelecallerMonthlyPlanRecord[]>([]);
  const [telecallerMonthlyPerformance, setTelecallerMonthlyPerformance] = useState<TelecallerMonthlyPerformanceRecord[]>([]);
  const [editingTelecallerPlanUser, setEditingTelecallerPlanUser] = useState<UserRecord | null>(null);
  const [editingTelecallerPlanDraft, setEditingTelecallerPlanDraft] = useState<TelecallerPlanEditDraft | null>(null);

  const [userSearch, setUserSearch] = useState("");
  const [debouncedUserSearch, setDebouncedUserSearch] = useState("");
  const [userStatus, setUserStatus] = useState<"Active" | "Inactive" | "">("");
  const [userRoleFilter, setUserRoleFilter] = useState<Role | "">("");

  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [editDraft, setEditDraft] = useState<UserEditDraft | null>(null);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedTelecallerSearch(telecallerSearch.trim());
    }, 300);
    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [telecallerSearch]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedUserSearch(userSearch.trim());
    }, 300);
    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [userSearch]);

  const handleDownloadUsers = async () => {
    if (!token) return;
    try {
      setLoading(true);
      const result = await usersApi.list(token);
      const allUsers = result.users;

      const headers = ["ID", "Name", "Email", "Phone", "Username", "Role", "Status", "Created At", "Last Login"];
      const rows = allUsers.map((u) =>
        [
          u.id,
          u.name,
          u.email,
          u.phone ?? "",
          u.username ?? "",
          u.role,
          u.isActive ? "Active" : "Inactive",
          u.createdAt ?? "",
          u.lastLoginAt ?? ""
        ]
          .map((value) => `"${String(value).replace(/"/g, '""')}"`)
          .join(",")
      );

      const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `users_export_${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error("Failed to export users:", err);
    } finally {
      setLoading(false);
    }
  };

  const load = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      if (view === "users") {
        const result = await usersApi.list(token, {
          status: userStatus || undefined,
          role: (userRoleFilter as Role) || undefined,
          q: debouncedUserSearch || undefined
        });
        setUsers(result.users);
        setTelecallerMonthlyPlans([]);
        setTelecallerMonthlyPerformance([]);
      } else if (view === "telecallers") {
        const [result, plansResult, performanceResult] = await Promise.all([
          usersApi.list(token, {
            role: "Telecaller",
            status: telecallerStatus || undefined,
            q: debouncedTelecallerSearch || undefined
          }),
          telecallerPerformanceApi.listPlans(telecallerMonthKey),
          telecallerPerformanceApi.listPerformance({ monthKey: telecallerMonthKey })
        ]);
        setUsers(result.users);
        setTelecallerMonthlyPlans(plansResult.plans);
        setTelecallerMonthlyPerformance(performanceResult.performance);
      } else if (view === "audit") {
        const result = await adminApi.listAuditLogs(token, 100);
        setLogs(result.logs);
        setTelecallerMonthlyPlans([]);
        setTelecallerMonthlyPerformance([]);
      } else if (view === "vendors") {
        const result = await vendorDetailsApi.list(token);
        setVendorForms(result);
        setTelecallerMonthlyPlans([]);
        setTelecallerMonthlyPerformance([]);
      } else if (view === "registrations") {
        const result = await vendorRegistrationApi.list(token);
        setVendorRegistrations(result);
        setTelecallerMonthlyPlans([]);
        setTelecallerMonthlyPerformance([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  };

  const openEditUser = (user: UserRecord) => {
    if (!currentUser) return;
    const policy = getUserManagementPolicy(currentUser.role, currentUser.id, user);
    if (!policy.canManage) {
      setError(policy.summary);
      return;
    }

    setEditingUser(user);
    setEditDraft(buildUserEditDraft(user));
    setError(null);
    setSuccess(null);
  };

  const closeEditUser = () => {
    setEditingUser(null);
    setEditDraft(null);
  };

  const telecallerPlansById = new Map(telecallerMonthlyPlans.map((plan) => [plan.telecallerId, plan] as const));
  const telecallerPerformanceById = new Map(
    telecallerMonthlyPerformance.map((performance) => [performance.telecallerId, performance] as const)
  );

  const openTelecallerPlanEditor = (user: UserRecord) => {
    const existingPlan = telecallerPlansById.get(user.id) ?? null;
    setEditingTelecallerPlanUser(user);
    setEditingTelecallerPlanDraft(buildTelecallerPlanDraft(user.id, telecallerMonthKey, existingPlan));
    setError(null);
    setSuccess(null);
  };

  const closeTelecallerPlanEditor = () => {
    setEditingTelecallerPlanUser(null);
    setEditingTelecallerPlanDraft(null);
  };

  const onAddPlanDraftRow = () => {
    setEditingTelecallerPlanDraft((current) =>
      current
        ? {
            ...current,
            slabs: [...current.slabs, createPlanDraftRow()]
          }
        : current
    );
  };

  const onUpdatePlanDraftRow = (
    rowId: string,
    field: keyof Omit<TelecallerPlanDraftRow, "id">,
    value: string
  ) => {
    setEditingTelecallerPlanDraft((current) =>
      current
        ? {
            ...current,
            slabs: current.slabs.map((row) => (row.id === rowId ? { ...row, [field]: value } : row))
          }
        : current
    );
  };

  const onRemovePlanDraftRow = (rowId: string) => {
    setEditingTelecallerPlanDraft((current) => {
      if (!current) {
        return current;
      }
      const remaining = current.slabs.filter((row) => row.id !== rowId);
      return {
        ...current,
        slabs: remaining.length > 0 ? remaining : [createPlanDraftRow()]
      };
    });
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, view, debouncedTelecallerSearch, telecallerStatus, debouncedUserSearch, userStatus, userRoleFilter, telecallerMonthKey]);

  const onCreateUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = {
      name: String(formData.get("name") ?? ""),
      username: String(formData.get("username") ?? ""),
      email: String(formData.get("email") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      role: String(formData.get("role") ?? "Telecaller") as Role,
      workspaceIds: [],
      temporaryPassword: String(formData.get("temporaryPassword") ?? "")
    };
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await usersApi.create(token, payload);
      setSuccess("User created.");
      await load();
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user.");
    } finally {
      setLoading(false);
    }
  };

  const onCreateTelecaller = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = {
      name: String(formData.get("name") ?? ""),
      username: String(formData.get("username") ?? ""),
      email: String(formData.get("email") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      role: "Telecaller" as const,
      workspaceIds: [],
      temporaryPassword: String(formData.get("temporaryPassword") ?? "")
    };
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await usersApi.create(token, payload);
      setSuccess("Telecaller created.");
      await load();
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create telecaller.");
    } finally {
      setLoading(false);
    }
  };

  const onSubmitTelecallerPlan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!currentUser || !editingTelecallerPlanUser || !editingTelecallerPlanDraft) {
      return;
    }
    if (currentUser.role !== "Owner" && currentUser.role !== "Admin") {
      setError("Only Owner or Admin can manage telecaller targets.");
      return;
    }

    const targetAmount = Number(editingTelecallerPlanDraft.targetAmount);
    const slabs = editingTelecallerPlanDraft.slabs
      .map((row) => ({
        thresholdPercent: Number(row.thresholdPercent),
        perBookingAmount: Number(row.perBookingAmount),
        monthlyBonusAmount: Number(row.monthlyBonusAmount)
      }))
      .filter(
        (row) =>
          Number.isFinite(row.thresholdPercent) &&
          Number.isFinite(row.perBookingAmount) &&
          Number.isFinite(row.monthlyBonusAmount)
      );

    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      setError("Target amount must be greater than zero.");
      return;
    }
    if (slabs.length === 0) {
      setError("Add at least one valid incentive slab.");
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await telecallerPerformanceApi.savePlan({
        telecallerId: editingTelecallerPlanUser.id,
        monthKey: editingTelecallerPlanDraft.monthKey,
        targetAmount,
        slabs,
        updatedBy: currentUser.id
      });
      setSuccess(`Monthly plan saved for ${editingTelecallerPlanUser.name}.`);
      closeTelecallerPlanEditor();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save telecaller target plan.");
    } finally {
      setLoading(false);
    }
  };

  const onSetUserActiveState = async (user: UserRecord, nextActive: boolean) => {
    if (!token || !currentUser) return;
    const policy = getUserManagementPolicy(currentUser.role, currentUser.id, user);
    if (!policy.canToggleStatus) {
      setError(policy.summary);
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      if (nextActive) {
        await usersApi.update(token, user.id, { isActive: true });
        setSuccess("User activated.");
      } else {
        await usersApi.deactivate(token, user.id);
        setSuccess("User deactivated.");
      }
      await load();
      if (editingUser?.id === user.id) {
        closeEditUser();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user status.");
    } finally {
      setLoading(false);
    }
  };

  const onSubmitEditUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || !currentUser || !editingUser || !editDraft) return;

    const policy = getUserManagementPolicy(currentUser.role, currentUser.id, editingUser);
    if (!policy.canManage) {
      setError(policy.summary);
      return;
    }

    const nextRole = policy.canEditRole ? editDraft.role : editingUser.role;
    if (!policy.allowedRoles.includes(nextRole)) {
      setError("Invalid role selected for this account.");
      return;
    }

    if (!editDraft.name.trim() || !editDraft.username.trim() || !editDraft.email.trim()) {
      setError("Name, username, and email are required.");
      return;
    }

    if (editDraft.notificationSound === "custom" && !editDraft.customSoundDataUrl.trim()) {
      setError("Provide a custom notification sound URL or switch to a preset sound.");
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await usersApi.update(token, editingUser.id, {
        name: editDraft.name.trim(),
        email: editDraft.email.trim().toLowerCase(),
        username: editDraft.username.trim(),
        phone: editDraft.phone.trim(),
        role: nextRole,
        isActive: policy.canToggleStatus ? editDraft.isActive : editingUser.isActive,
        workspaceIds: parseWorkspaceIds(editDraft.workspaceIdsText),
        notificationSettings: {
          sound: editDraft.notificationSound,
          browserPushEnabled: editDraft.browserPushEnabled,
          customSoundDataUrl:
            editDraft.notificationSound === "custom" ? editDraft.customSoundDataUrl.trim() || undefined : undefined
        }
      });
      setSuccess("User updated.");
      await load();
      closeEditUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user.");
    } finally {
      setLoading(false);
    }
  };

  const onDeleteUser = async (user: UserRecord) => {
    if (!token || !currentUser) return;
    const policy = getUserManagementPolicy(currentUser.role, currentUser.id, user);
    if (!policy.canDelete) {
      setError(policy.summary);
      return;
    }
    const confirmed = window.confirm(`Deactivate user "${user.name}"?`);
    if (!confirmed) return;
    await onSetUserActiveState(user, false);
  };

  const onPermanentDeleteUser = async (user: UserRecord) => {
    if (!token || !currentUser) return;
    const policy = getUserManagementPolicy(currentUser.role, currentUser.id, user);
    if (!policy.canDelete) {
      setError(policy.summary);
      return;
    }
    const confirmed = window.confirm(`PERMANENTLY DELETE user "${user.name}"? This action is irreversible and will remove their account entirely.`);
    if (!confirmed) return;

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await usersApi.delete(token, user.id);
      setSuccess("User deleted permanently.");
      await load();
      if (editingUser?.id === user.id) {
        closeEditUser();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete user.");
    } finally {
      setLoading(false);
    }
  };


  const renderUserActions = (user: UserRecord) => {
    if (!currentUser) {
      return <span className="text-xs text-muted">Read-only</span>;
    }

    const policy = getUserManagementPolicy(currentUser.role, currentUser.id, user);
    if (!policy.canManage) {
      return <span className="text-xs text-muted">Read-only</span>;
    }

    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => openEditUser(user)}
          className="ui-btn ui-btn-info min-h-8 px-2 py-1 text-xs"
        >
          Manage
        </button>
        {policy.canToggleStatus ? (
          <button
            type="button"
            onClick={() => void (user.isActive ? onDeleteUser(user) : onSetUserActiveState(user, true))}
            className={`ui-btn min-h-8 px-2 py-1 text-xs ${user.isActive ? "ui-btn-danger" : "ui-btn-success"}`}
          >
            {user.isActive ? "Deactivate" : "Activate"}
          </button>
        ) : null}
        {policy.canDelete ? (
          <button
            type="button"
            onClick={() => void onPermanentDeleteUser(user)}
            className="ui-btn ui-btn-danger min-h-8 px-2 py-1 text-xs"
            title="Permanent Delete"
          >
            Delete
          </button>
        ) : null}
      </div>
    );
  };

  const renderTelecallerActions = (user: UserRecord) => {
    const canManagePlans = currentUser?.role === "Owner" || currentUser?.role === "Admin";

    return (
      <div className="flex flex-wrap items-center gap-2">
        {canManagePlans ? (
          <button
            type="button"
            onClick={() => openTelecallerPlanEditor(user)}
            className="ui-btn ui-btn-warning min-h-8 px-2 py-1 text-xs"
          >
            Target Plan
          </button>
        ) : null}
        {renderUserActions(user)}
      </div>
    );
  };

  const editingPolicy = currentUser && editingUser ? getUserManagementPolicy(currentUser.role, currentUser.id, editingUser) : null;
  const selectedRoleDetails = editDraft ? roleCapabilityRows.find((row) => row.role === editDraft.role)?.capabilities : null;

  if (!session || !token || !currentUser) {
    return null;
  }
  if ((currentUser.role === "Developer" || currentUser.role === "Backend") && view !== "roles" && view !== "telecallers") {
    return <Navigate replace to="/admin/telecallers" />;
  }
  if (view === "vendors" && currentUser.role !== "Owner" && currentUser.role !== "Admin") {
    return <Navigate replace to="/admin/roles" />;
  }
  if (view === "registrations" && currentUser.role !== "Owner" && currentUser.role !== "Admin") {
    return <Navigate replace to="/admin/roles" />;
  }

  const openApprovalDialog = (registrationId: string) => {
    setPendingApprovalId(registrationId);
    setRevenueShareInput("");
  };

  const closeApprovalDialog = () => {
    setPendingApprovalId(null);
    setRevenueShareInput("");
  };

  const confirmApproval = async () => {
    if (!token || !pendingApprovalId) return;
    const share = Number(revenueShareInput);
    if (!Number.isFinite(share) || share < 0 || share > 100) {
      setError("Revenue Share must be a valid number between 0 and 100.");
      return;
    }
    const registrationId = pendingApprovalId;
    closeApprovalDialog();
    setRegActionLoading(registrationId);
    setError(null);
    try {
      await vendorRegistrationApi.approve(token, registrationId, share);
      setSuccess("Vendor registration approved and account activated.");
      setVendorRegistrations((prev) => prev.map((r) => r.id === registrationId ? { ...r, status: "Approved" } : r));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to approve registration.");
    } finally {
      setRegActionLoading(null);
    }
  };

  const onRejectRegistration = async (registrationId: string) => {
    if (!token) return;
    setRegActionLoading(registrationId);
    setError(null);
    try {
      await vendorRegistrationApi.reject(token, registrationId);
      setSuccess("Vendor registration rejected.");
      setVendorRegistrations((prev) => prev.map((r) => r.id === registrationId ? { ...r, status: "Rejected" } : r));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reject registration.");
    } finally {
      setRegActionLoading(null);
    }
  };

  const confirmDeleteVendor = async () => {
    if (!token || !pendingDeleteVendor) return;
    const vendor = pendingDeleteVendor;
    setPendingDeleteVendor(null);
    setVendorDeleteLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const summary = await vendorRegistrationApi.deleteVendor(token, vendor.userId);
      setVendorForms((prev) => prev.filter((v) => v.userId !== vendor.userId));
      setSuccess(
        `Vendor "${vendor.vendorName}" deleted — ` +
        `${summary.deletedBillingTransactions} transactions, ` +
        `${summary.deletedLedgerEntries} ledger entries, ` +
        `${summary.deletedVendorInvoices} invoices, ` +
        `${summary.deletedGames} game(s) removed.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete vendor.");
    } finally {
      setVendorDeleteLoading(false);
    }
  };

  return (
    <ModulePageLayout
      moduleTab="Admin"
      title={`Admin ${view[0]?.toUpperCase() ?? ""}${view.slice(1)}`}
      subtitle="User governance, audit trail, and role model controls."
      breadcrumbs={["Pipeline", "Admin", view]}
      subnav={subnav}
    >
      {error ? <p className="mb-3 rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical">{error}</p> : null}
      {success ? <p className="mb-3 rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-sm text-success">{success}</p> : null}

      {view === "telecallers" ? (
        <>
          <FilterBar>
            <FilterField label="Search">
              <input
                className="ui-field min-h-10"
                value={telecallerSearch}
                onChange={(event) => setTelecallerSearch(event.target.value)}
                placeholder="Name, username, email, phone"
              />
            </FilterField>
            <FilterField label="Status">
              <select
                className="ui-field min-h-10"
                value={telecallerStatus}
                onChange={(event) => setTelecallerStatus(event.target.value as "Active" | "Inactive" | "")}
              >
                <option value="">All</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </FilterField>
            <FilterField label="Performance Month">
              <input
                className="ui-field min-h-10"
                type="month"
                value={telecallerMonthKey}
                onChange={(event) => setTelecallerMonthKey(telecallerPerformanceApi.normalizeMonthKey(event.target.value))}
              />
            </FilterField>
          </FilterBar>

          {(session.user.role === "Owner" || session.user.role === "Admin") ? (
            <div className="mb-4">
              <DetailPanel title="Add Telecaller">
                <form className="grid grid-cols-1 gap-2 md:grid-cols-6" onSubmit={onCreateTelecaller}>
                  <input className="ui-field min-h-10" name="name" placeholder="Name" required />
                  <input className="ui-field min-h-10" name="username" placeholder="Username" required />
                  <input className="ui-field min-h-10" name="email" type="email" placeholder="Email" required />
                  <input className="ui-field min-h-10" name="phone" placeholder="Phone" required />
                  <input
                    className="ui-field min-h-10"
                    name="temporaryPassword"
                    type="password"
                    placeholder="Temporary password"
                    required
                  />
                  <button type="submit" className="ui-btn ui-btn-primary">
                    Create
                  </button>
                </form>
              </DetailPanel>
            </div>
          ) : null}

          <DataTable
            columns={[
              { key: "name", header: "Name", render: (user) => user.name },
              { key: "username", header: "Username", render: (user) => user.username ?? "-" },
              { key: "email", header: "Email", render: (user) => user.email },
              { key: "phone", header: "Phone", render: (user) => user.phone ?? "-" },
              { key: "active", header: "Status", render: (user) => (user.isActive ? "Active" : "Inactive") },
              {
                key: "target",
                header: "Target",
                render: (user) => {
                  const performance = telecallerPerformanceById.get(user.id);
                  return performance?.hasPlan ? formatCurrency(performance.targetAmount) : "-";
                }
              },
              {
                key: "achieved",
                header: "Achieved",
                render: (user) => formatCurrency(telecallerPerformanceById.get(user.id)?.bookedAmount ?? 0)
              },
              {
                key: "bookings",
                header: "Bookings",
                render: (user) => String(telecallerPerformanceById.get(user.id)?.bookingCount ?? 0)
              },
              {
                key: "incentive",
                header: "Estimated Incentive",
                render: (user) => formatCurrency(telecallerPerformanceById.get(user.id)?.estimatedIncentiveTotal ?? 0)
              },
              {
                key: "lastLogin",
                header: "Last Login",
                render: (user) => (user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : "-")
              },
              {
                key: "actions",
                header: "Actions",
                render: (user) => renderTelecallerActions(user)
              }
            ]}
            rows={users}
            rowKey={(user) => user.id}
            emptyMessage={loading ? "Loading telecallers..." : "No telecallers found."}
          />
        </>
      ) : null}

      {view === "users" ? (
        <>
          <FilterBar>
            <FilterField label="Search">
              <input
                className="ui-field min-h-10"
                value={userSearch}
                onChange={(event) => setUserSearch(event.target.value)}
                placeholder="Name, username, email, phone"
              />
            </FilterField>
            <FilterField label="Role">
              <select
                className="ui-field min-h-10"
                value={userRoleFilter}
                onChange={(event) => setUserRoleFilter(event.target.value as Role | "")}
              >
                <option value="">All Roles</option>
                {roleOptions.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Status">
              <select
                className="ui-field min-h-10"
                value={userStatus}
                onChange={(event) => setUserStatus(event.target.value as "Active" | "Inactive" | "")}
              >
                <option value="">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </FilterField>
            <div className="flex items-end">
              <button
                type="button"
                onClick={handleDownloadUsers}
                disabled={loading}
                className="ui-btn ui-btn-success min-h-10 px-4"
              >
                {loading ? "Exporting..." : "Download CSV"}
              </button>
            </div>
          </FilterBar>

          <DetailPanel title="Create User">
            <form className="grid grid-cols-1 gap-2 md:grid-cols-7" onSubmit={onCreateUser}>
              <input className="ui-field min-h-10" name="name" placeholder="Name" required />
              <input className="ui-field min-h-10" name="username" placeholder="Username" required />
              <input className="ui-field min-h-10" name="email" type="email" placeholder="Email" required />
              <input className="ui-field min-h-10" name="phone" placeholder="Phone" required />
              <select className="ui-field min-h-10" name="role" defaultValue="Telecaller">
                <option value="Owner">Owner</option>
                <option value="Admin">Admin</option>
                <option value="Telecaller">Telecaller</option>
                <option value="Cashier">Cashier</option>
                <option value="TrackMarshall">TrackMarshall</option>
                <option value="Editor">Editor</option>
                <option value="Developer">Developer</option>
                <option value="Backend">Backend</option>
                <option value="ThirdParty">ThirdParty</option>
              </select>
              <input className="ui-field min-h-10" name="temporaryPassword" type="password" placeholder="Temporary password" required />
              <button type="submit" className="ui-btn ui-btn-primary">
                Create
              </button>
            </form>
          </DetailPanel>
          <div className="mt-4">
            <DataTable
              columns={[
                { key: "name", header: "Name", render: (user) => user.name },
                { key: "username", header: "Username", render: (user) => user.username ?? "-" },
                { key: "email", header: "Email", render: (user) => user.email },
                { key: "role", header: "Role", render: (user) => user.role },
                { key: "active", header: "Status", render: (user) => (user.isActive ? "Active" : "Inactive") },
                {
                  key: "actions",
                  header: "Actions",
                  render: (user) => renderUserActions(user)
                }
              ]}
              rows={users}
              rowKey={(user) => user.id}
              emptyMessage={loading ? "Loading users..." : "No users found."}
            />
          </div>
        </>
      ) : null}

      {view === "audit" ? (
        <DataTable
          columns={[
            { key: "action", header: "Action", render: (log) => log.action },
            { key: "entity", header: "Entity", render: (log) => log.entityType },
            { key: "time", header: "Timestamp", render: (log) => new Date(log.createdAt).toLocaleString() }
          ]}
          rows={logs}
          rowKey={(log) => log.id}
          emptyMessage={loading ? "Loading logs..." : "No logs found."}
        />
      ) : null}

      {view === "roles" ? (
        <DataTable
          columns={[
            { key: "role", header: "Role", render: (row) => row.role },
            { key: "capability", header: "Capabilities", render: (row) => row.capabilities }
          ]}
          rows={roleCapabilityRows}
          rowKey={(row) => row.role}
          emptyMessage="No role data."
        />
      ) : null}

      {view === "vendors" ? (
        <DataTable
          columns={[
            { key: "submittedAt", header: "Submitted At", render: (row) => new Date(row.submittedAt).toLocaleString() },
            { key: "userName", header: "Employee", render: (row) => row.userName },
            { key: "userEmail", header: "Employee Email", render: (row) => row.userEmail },
            { key: "particular", header: "Particular", render: (row) => row.particular },
            { key: "vendorName", header: "Vendor Name", render: (row) => row.vendorName },
            { key: "mobileNumber", header: "Mobile", render: (row) => row.mobileNumber },
            { key: "email", header: "Vendor Email", render: (row) => row.email },
            { key: "preferredActivity", header: "Preferred Activity", render: (row) => row.preferredActivity },
            { key: "priceInclusiveGst", header: "Price Incl. GST", render: (row) => `${row.priceInclusiveGst}` },
            { key: "revenueShare", header: "Revenue Share", render: (row) => `${row.revenueShare}%` },
            { key: "address", header: "Address", render: (row) => row.address },
            { key: "bankAccountNumber", header: "Bank Account", render: (row) => row.bankAccountNumber },
            { key: "bankName", header: "Bank Name", render: (row) => row.bankName },
            { key: "ifscCode", header: "IFSC", render: (row) => row.ifscCode },
            { key: "branch", header: "Branch", render: (row) => row.branch },
            { key: "status", header: "Status", render: (row) => row.status },
            {
              key: "actions",
              header: "Actions",
              render: (row) => (
                <button
                  type="button"
                  disabled={vendorDeleteLoading}
                  onClick={() => setPendingDeleteVendor(row)}
                  className="ui-btn ui-btn-danger min-h-8 px-2 py-1 text-xs disabled:opacity-50"
                >
                  Delete
                </button>
              )
            }
          ]}
          rows={vendorForms}
          rowKey={(row) => row.userId}
          emptyMessage={loading ? "Loading vendor forms..." : "No vendor forms submitted yet."}
        />
      ) : null}

      {view === "registrations" ? (
        <div className="space-y-4">
          {loading ? (
            <p className="text-sm text-muted">Loading vendor requests...</p>
          ) : vendorRegistrations.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/60 bg-surface/50 px-4 py-8 text-center text-sm text-muted">
              No vendor registration requests yet.
            </p>
          ) : (
            vendorRegistrations.map((reg) => {
              const isPending = reg.status === "Pending";
              const isActing = regActionLoading === reg.id;
              const branchLabel = reg.branchId === "0" ? "Vizag" : reg.branchId === "1" ? "Kakinada" : reg.branchId === "2" ? "Rajahmundry" : reg.branchId;
              return (
                <div
                  key={reg.id}
                  className={`rounded-2xl border bg-panel p-5 shadow-sm transition-all ${
                    isPending ? "border-warning/30 bg-warning/5" : reg.status === "Approved" ? "border-success/30" : "border-border/50 opacity-70"
                  }`}
                >
                  {/* Header row */}
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-semibold text-text">{reg.vendorName}</h4>
                        <span className="text-xs text-muted">·</span>
                        <span className="text-sm text-muted">{reg.companyName}</span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            isPending
                              ? "border-warning/40 bg-warning/10 text-warning"
                              : reg.status === "Approved"
                              ? "border-success/40 bg-success/10 text-success"
                              : "border-critical/30 bg-critical/10 text-critical"
                          }`}
                        >
                          {reg.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        Submitted {new Date(reg.submittedAt).toLocaleString()}
                        {reg.reviewedBy ? ` · Reviewed by ${reg.reviewedBy}` : ""}
                      </p>
                    </div>
                    {isPending && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isActing}
                          onClick={() => openApprovalDialog(reg.id)}
                          className="ui-btn ui-btn-success min-h-9 px-4 py-1.5 text-xs disabled:opacity-60"
                        >
                          {isActing ? "Processing..." : "Approve"}
                        </button>
                        <button
                          type="button"
                          disabled={isActing}
                          onClick={() => void onRejectRegistration(reg.id)}
                          className="ui-btn ui-btn-danger min-h-9 px-4 py-1.5 text-xs disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Details grid */}
                  <div className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      { label: "Branch", value: branchLabel },
                      { label: "Mobile", value: reg.mobileNumber },
                      { label: "Email", value: reg.email },
                      { label: "GST Number", value: reg.gstNumber || "—" },
                      { label: "Bank Account", value: reg.bankAccountNumber },
                      { label: "Bank Name", value: reg.bankName },
                      { label: "IFSC Code", value: reg.ifscCode },
                      { label: "Bank Branch", value: reg.bankBranch },
                      { label: "Address", value: reg.address }
                    ].map(({ label, value }) => (
                      <div key={label}>
                        <span className="font-semibold uppercase tracking-wider text-muted">{label}: </span>
                        <span className="text-text">{value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : null}

      {/* Delete Vendor confirmation dialog */}
      {pendingDeleteVendor ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={(e) => { if (e.target === e.currentTarget) setPendingDeleteVendor(null); }}
        >
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-xl border border-border/70 bg-panel shadow-2xl">
            <div className="border-b border-border px-6 py-4">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-critical">Irreversible Action</p>
              <h3 className="mt-1 font-display text-lg tracking-tight text-text">Delete Vendor</h3>
            </div>
            <div className="space-y-3 p-6">
              <p className="text-sm text-text">
                You are about to permanently delete <strong>{pendingDeleteVendor.vendorName}</strong>.
              </p>
              <p className="text-sm text-muted">The following data will be erased and cannot be recovered:</p>
              <ul className="ml-4 list-disc space-y-1 text-sm text-muted">
                <li>Vendor profile and registration record</li>
                <li>ThirdParty user account and login access</li>
                <li>All billing transactions linked to this vendor</li>
                <li>All ledger entries and vendor invoices</li>
                <li>All vendor-owned games and activity variants</li>
              </ul>
              <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                Company invoices are preserved as they record company-wide revenue.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
              <button
                type="button"
                onClick={() => setPendingDeleteVendor(null)}
                className="ui-btn ui-btn-neutral min-h-10 px-4 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmDeleteVendor()}
                className="ui-btn ui-btn-danger min-h-10 px-4 text-sm"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Revenue Share approval dialog */}
      {pendingApprovalId ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm" onClick={(e) => { if (e.target === e.currentTarget) closeApprovalDialog(); }}>
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-xl border border-border/70 bg-panel shadow-2xl">
            <div className="border-b border-border px-6 py-4">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Approve Vendor</p>
              <h3 className="mt-1 font-display text-lg tracking-tight text-text">Revenue Share</h3>
            </div>
            <div className="space-y-4 p-6">
              <p className="text-sm text-muted">
                Enter the revenue share percentage for this vendor before approving. This value will be saved in the vendor profile for future revenue calculations.
              </p>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Revenue Share (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={revenueShareInput}
                  onChange={(e) => setRevenueShareInput(e.target.value)}
                  placeholder="e.g. 15"
                  className="ui-field min-h-11 w-full"
                  autoFocus
                  onKeyDown={(e) => { if (e.key === "Enter") void confirmApproval(); }}
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
              <button type="button" onClick={closeApprovalDialog} className="ui-btn ui-btn-neutral min-h-10 px-4 text-sm">Cancel</button>
              <button type="button" onClick={() => void confirmApproval()} className="ui-btn ui-btn-success min-h-10 px-4 text-sm">Confirm &amp; Approve</button>
            </div>
          </div>
        </div>
      ) : null}

      {editingTelecallerPlanUser && editingTelecallerPlanDraft ? (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-base/75 p-4 backdrop-blur-sm">
          <div className="mx-auto flex min-h-full w-full max-w-5xl items-center justify-center py-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="telecaller-plan-title"
              className="w-full rounded-2xl border border-border/80 bg-panel shadow-panel"
            >
              <div className="flex flex-col gap-3 border-b border-border/70 px-5 py-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <h4 id="telecaller-plan-title" className="text-2xl font-semibold text-text">
                    Monthly Target Plan
                  </h4>
                  <p className="text-sm text-muted">
                    Set the target amount and progressive incentive slabs for {editingTelecallerPlanUser.name} in {editingTelecallerPlanDraft.monthKey}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeTelecallerPlanEditor}
                  className="ui-btn ui-btn-neutral min-h-9 self-start px-3 py-1.5 text-sm"
                >
                  Close
                </button>
              </div>

              <form onSubmit={onSubmitTelecallerPlan} className="space-y-5 px-5 py-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="telecaller-plan-month">
                      Month
                    </label>
                    <input
                      id="telecaller-plan-month"
                      className="ui-field w-full"
                      type="month"
                      value={editingTelecallerPlanDraft.monthKey}
                      disabled
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="telecaller-plan-target">
                      Target Amount
                    </label>
                    <input
                      id="telecaller-plan-target"
                      className="ui-field w-full"
                      type="number"
                      min={1}
                      step="0.01"
                      value={editingTelecallerPlanDraft.targetAmount}
                      onChange={(event) =>
                        setEditingTelecallerPlanDraft((current) =>
                          current ? { ...current, targetAmount: event.target.value } : current
                        )
                      }
                      placeholder="50000"
                      required
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-border/70 bg-surface/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h5 className="text-lg font-semibold text-text">Incentive Slabs</h5>
                      <p className="text-sm text-muted">Each slab defines the threshold percent, per-booking payout, and one-time monthly bonus.</p>
                    </div>
                    <button type="button" onClick={onAddPlanDraftRow} className="ui-btn ui-btn-info min-h-9 px-3 py-1.5 text-sm">
                      Add Slab
                    </button>
                  </div>

                  <div className="mt-4 space-y-3">
                    {editingTelecallerPlanDraft.slabs.map((row, index) => (
                      <div key={row.id} className="grid gap-3 rounded-2xl border border-border/70 bg-panel p-4 md:grid-cols-[1fr,1fr,1fr,auto]">
                        <div>
                          <label className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">
                            Threshold %
                          </label>
                          <input
                            className="ui-field w-full"
                            type="number"
                            min={1}
                            step="0.01"
                            value={row.thresholdPercent}
                            onChange={(event) => onUpdatePlanDraftRow(row.id, "thresholdPercent", event.target.value)}
                            placeholder={index === 0 ? "50" : "100"}
                            required
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">
                            Per Booking
                          </label>
                          <input
                            className="ui-field w-full"
                            type="number"
                            min={0}
                            step="0.01"
                            value={row.perBookingAmount}
                            onChange={(event) => onUpdatePlanDraftRow(row.id, "perBookingAmount", event.target.value)}
                            placeholder="100"
                            required
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs uppercase tracking-[0.12em] text-muted">
                            Monthly Bonus
                          </label>
                          <input
                            className="ui-field w-full"
                            type="number"
                            min={0}
                            step="0.01"
                            value={row.monthlyBonusAmount}
                            onChange={(event) => onUpdatePlanDraftRow(row.id, "monthlyBonusAmount", event.target.value)}
                            placeholder="1000"
                            required
                          />
                        </div>
                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={() => onRemovePlanDraftRow(row.id)}
                            className="ui-btn ui-btn-danger min-h-10 px-3 py-1.5 text-sm"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-4">
                  <button type="button" onClick={closeTelecallerPlanEditor} className="ui-btn ui-btn-neutral min-h-10" disabled={loading}>
                    Cancel
                  </button>
                  <button type="submit" className="ui-btn ui-btn-primary min-h-10" disabled={loading}>
                    {loading ? "Saving..." : "Save Target Plan"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : null}

      {editingUser && editDraft && editingPolicy ? (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-base/75 p-4 backdrop-blur-sm">
          <div className="mx-auto flex min-h-full w-full max-w-4xl items-center justify-center py-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="manage-user-title"
              className="w-full rounded-2xl border border-border/80 bg-panel shadow-panel"
            >
              <div className="flex flex-col gap-3 border-b border-border/70 px-5 py-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <h4 id="manage-user-title" className="text-2xl font-semibold text-text">
                    Manage User Access
                  </h4>
                  <p className="text-sm text-muted">
                    Update profile details, permissions, workspace access, and notification preferences for {editingUser.name}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeEditUser}
                  className="ui-btn ui-btn-neutral min-h-9 self-start px-3 py-1.5 text-sm"
                >
                  Close
                </button>
              </div>

              <form onSubmit={onSubmitEditUser} className="space-y-5 px-5 py-4">
                <div className="grid gap-3 rounded-2xl border border-info/25 bg-info/5 p-4 md:grid-cols-3">
                  <div>
                    <p className="text-xs uppercase tracking-[0.2em] text-muted">User ID</p>
                    <p className="mt-1 text-sm font-medium text-text">{editingUser.id}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-[0.2em] text-muted">Current Status</p>
                    <p className="mt-1 text-sm font-medium text-text">{editingUser.isActive ? "Active" : "Inactive"}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-[0.2em] text-muted">Last Login</p>
                    <p className="mt-1 text-sm font-medium text-text">
                      {editingUser.lastLoginAt ? new Date(editingUser.lastLoginAt).toLocaleString() : "No login recorded"}
                    </p>
                  </div>
                  <div className="md:col-span-3">
                    <p className="text-xs uppercase tracking-[0.2em] text-muted">Access Policy</p>
                    <p className="mt-1 text-sm text-text">{editingPolicy.summary}</p>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-name">
                      Full Name
                    </label>
                    <input
                      id="edit-user-name"
                      className="ui-field w-full"
                      value={editDraft.name}
                      onChange={(event) => setEditDraft((current) => (current ? { ...current, name: event.target.value } : current))}
                      placeholder="Full name"
                      disabled={loading}
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-username">
                      Username
                    </label>
                    <input
                      id="edit-user-username"
                      className="ui-field w-full"
                      value={editDraft.username}
                      onChange={(event) => setEditDraft((current) => (current ? { ...current, username: event.target.value } : current))}
                      placeholder="Username"
                      autoCapitalize="none"
                      disabled={loading}
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-email">
                      Email
                    </label>
                    <input
                      id="edit-user-email"
                      type="email"
                      className="ui-field w-full"
                      value={editDraft.email}
                      onChange={(event) => setEditDraft((current) => (current ? { ...current, email: event.target.value } : current))}
                      placeholder="user@example.com"
                      autoCapitalize="none"
                      disabled={loading}
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-phone">
                      Phone
                    </label>
                    <input
                      id="edit-user-phone"
                      className="ui-field w-full"
                      value={editDraft.phone}
                      onChange={(event) => setEditDraft((current) => (current ? { ...current, phone: event.target.value } : current))}
                      placeholder="Phone number"
                      disabled={loading}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-role">
                      Role
                    </label>
                    <select
                      id="edit-user-role"
                      className="ui-field w-full"
                      value={editDraft.role}
                      onChange={(event) =>
                        setEditDraft((current) => (current ? { ...current, role: event.target.value as Role } : current))
                      }
                      disabled={loading || !editingPolicy.canEditRole}
                    >
                      {editingPolicy.allowedRoles.map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-xs text-muted">
                      {editingPolicy.canEditRole
                        ? selectedRoleDetails ?? "Choose the role that matches the user's operational scope."
                        : "Role changes are restricted for this account."}
                    </p>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-status">
                      Account Status
                    </label>
                    <select
                      id="edit-user-status"
                      className="ui-field w-full"
                      value={editDraft.isActive ? "active" : "inactive"}
                      onChange={(event) =>
                        setEditDraft((current) =>
                          current ? { ...current, isActive: event.target.value === "active" } : current
                        )
                      }
                      disabled={loading || !editingPolicy.canToggleStatus}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                    <p className="mt-1 text-xs text-muted">
                      {editingPolicy.canToggleStatus
                        ? "Inactive users keep their record but cannot sign in."
                        : "Status changes are restricted for this account."}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-workspaces">
                    Workspace Access
                  </label>
                  <input
                    id="edit-user-workspaces"
                    className="ui-field w-full"
                    value={editDraft.workspaceIdsText}
                    onChange={(event) =>
                      setEditDraft((current) => (current ? { ...current, workspaceIdsText: event.target.value } : current))
                    }
                    placeholder="Comma-separated workspace IDs"
                    disabled={loading}
                  />
                  <p className="mt-1 text-xs text-muted">
                    Use workspace document IDs. Duplicate values are removed when the update is saved.
                  </p>
                </div>

                <div className="grid gap-4 rounded-2xl border border-border/70 bg-surface/40 p-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-sound">
                      Notification Sound
                    </label>
                    <select
                      id="edit-user-sound"
                      className="ui-field w-full"
                      value={editDraft.notificationSound}
                      onChange={(event) =>
                        setEditDraft((current) =>
                          current ? { ...current, notificationSound: event.target.value as NotificationSound } : current
                        )
                      }
                      disabled={loading}
                    >
                      {notificationSoundOptions.map((sound) => (
                        <option key={sound} value={sound}>
                          {sound === "off" ? "Off" : sound === "custom" ? "Custom URL" : sound[0].toUpperCase() + sound.slice(1)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center rounded-xl border border-border/70 bg-panel px-3 py-2">
                    <label className="flex items-center gap-3 text-sm text-text">
                      <input
                        type="checkbox"
                        checked={editDraft.browserPushEnabled}
                        onChange={(event) =>
                          setEditDraft((current) =>
                            current ? { ...current, browserPushEnabled: event.target.checked } : current
                          )
                        }
                        disabled={loading}
                      />
                      Enable browser push notifications
                    </label>
                  </div>
                  {editDraft.notificationSound === "custom" ? (
                    <div className="md:col-span-2">
                      <label className="mb-1 block text-sm text-muted" htmlFor="edit-user-custom-sound">
                        Custom Sound URL
                      </label>
                      <input
                        id="edit-user-custom-sound"
                        className="ui-field w-full"
                        value={editDraft.customSoundDataUrl}
                        onChange={(event) =>
                          setEditDraft((current) =>
                            current ? { ...current, customSoundDataUrl: event.target.value } : current
                          )
                        }
                        placeholder="https://example.com/notification.mp3 or data:audio/..."
                        disabled={loading}
                      />
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2 border-t border-border/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-xs text-muted">
                    {editingPolicy.canDelete
                      ? "You can update this account or change its active status from here."
                      : "Only an Owner can deactivate or re-role this account."}
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    {editingPolicy.canToggleStatus ? (
                      <button
                        type="button"
                        onClick={() => void (editingUser.isActive ? onDeleteUser(editingUser) : onSetUserActiveState(editingUser, true))}
                        disabled={loading}
                        className={`ui-btn min-h-10 ${editingUser.isActive ? "ui-btn-danger" : "ui-btn-success"} disabled:opacity-70`}
                      >
                        {editingUser.isActive ? "Deactivate User" : "Activate User"}
                      </button>
                    ) : null}
                    {editingPolicy.canDelete ? (
                      <button
                        type="button"
                        onClick={() => void onPermanentDeleteUser(editingUser)}
                        disabled={loading}
                        className="ui-btn ui-btn-danger min-h-10 disabled:opacity-70"
                      >
                        Delete Permanently
                      </button>
                    ) : null}
                    <button type="button" onClick={closeEditUser} className="ui-btn ui-btn-neutral min-h-10" disabled={loading}>
                      Cancel
                    </button>
                    <button type="submit" className="ui-btn ui-btn-primary min-h-10 disabled:opacity-70" disabled={loading}>
                      {loading ? "Saving..." : "Save Changes"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : null}
    </ModulePageLayout>
  );
};

export default AdminModule;
