import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { leadsApi } from "../../../api/leads";
import { telecallerPerformanceApi } from "../../../api/telecaller-performance";
import {
  LeadImportResult,
  LeadRecord,
  LeadStatus,
  LoginResponse,
  Role,
  TelecallerMonthlyPerformanceRecord,
  UserRecord
} from "../../../api/types";
import { usersApi } from "../../../api/users";
import { useAsyncAction } from "../../shared/useAsyncAction";
import { parseLeadWorkbookFile } from "../excel-import";
import {
  applySourceFilter,
  deriveLeadMetrics,
  getFeedbackTimestamp,
  hasSubmittedFeedback,
  isCallbackQueueLead,
  leadStatusSortRank,
  safeTimestamp
} from "../helpers";
import {
  callbackQueueStatuses,
  feedbackSubmittedStatuses,
  leadStatuses,
  LEADS_PAGE_SIZE
} from "../constants";
import type { FeedbackOutcome, LeadsView, TelecallerPerformanceRow } from "../types";
import { readClampedNumberSearchParam, readSearchParam } from "../../../lib/search-params";

interface UseLeadsDataParams {
  view: LeadsView;
  token: string | undefined;
  session: LoginResponse | null;
  role: Role | undefined;
}

export const useLeadsData = ({ view, token, session, role }: UseLeadsDataParams) => {
  const [searchParams] = useSearchParams();

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [leadsNextCursor, setLeadsNextCursor] = useState<string | undefined>();
  const [leadsHasMore, setLeadsHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMoreLeads, setLoadingMoreLeads] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [telecallerMonthlyPerformance, setTelecallerMonthlyPerformance] = useState<TelecallerMonthlyPerformanceRecord[]>([]);
  const [importing, setImporting] = useState(false);
  const [downloadingSample, setDownloadingSample] = useState(false);
  const [importSummary, setImportSummary] = useState<LeadImportResult | null>(null);

  // ---------------------------------------------------------------------------
  // Derived search-param values
  // ---------------------------------------------------------------------------
  const statusFilter = (readSearchParam(searchParams, "status") as LeadStatus | "") || null;
  const sourceFilter = readSearchParam(searchParams, "source") || null;
  const analyticsMonth = telecallerPerformanceApi.normalizeMonthKey(
    readSearchParam(searchParams, "month") || undefined
  );

  const isLeadListView = view === "pool" || view === "my" || view === "feedback" || view === "callbacks";
  const shouldUseStatusFilter = view === "pool" || view === "my";
  const derivedStatusFilter = shouldUseStatusFilter ? statusFilter ?? undefined : undefined;

  const leadOwnerFilter = session
    ? view === "my"
      ? session.user.id
      : role === "Telecaller" && (view === "feedback" || view === "callbacks")
        ? session.user.id
        : undefined
    : undefined;

  // ---------------------------------------------------------------------------
  // Async action runner
  // ---------------------------------------------------------------------------
  const run = useAsyncAction({
    setBusy: setLoading,
    setError,
    setSuccess: setSuccessMessage
  });

  // ---------------------------------------------------------------------------
  // Resolve telecaller name helper
  // ---------------------------------------------------------------------------
  const resolveTelecallerName = useCallback(
    (userId: string | undefined): string | null => {
      const normalized = userId?.trim();
      if (!normalized) {
        return null;
      }
      if (session && normalized === session.user.id) {
        return session.user.name;
      }
      const matched = users.find((user) => user.id === normalized);
      return matched?.name ?? normalized;
    },
    [session, users]
  );

  // ---------------------------------------------------------------------------
  // Data loaders
  // ---------------------------------------------------------------------------
  const reloadLeadList = useCallback(async () => {
    if (!token || !session || (!isLeadListView && view !== "analytics")) {
      return;
    }

    const result = await leadsApi.list(token, {
      status: view === "analytics" ? undefined : derivedStatusFilter,
      assignedTo: leadOwnerFilter,
      limit: view === "analytics" ? undefined : LEADS_PAGE_SIZE
    });
    setLeads(result.leads);
    if (view === "analytics") {
      setLeadsHasMore(false);
      setLeadsNextCursor(undefined);
      return;
    }
    setLeadsHasMore(Boolean(result.nextCursor));
    setLeadsNextCursor(result.nextCursor);
  }, [token, session, isLeadListView, view, derivedStatusFilter, leadOwnerFilter]);

  const reloadTelecallerMonthlyPerformance = useCallback(async () => {
    if (!token || view !== "analytics") {
      setTelecallerMonthlyPerformance([]);
      return;
    }

    const result = await telecallerPerformanceApi.listPerformance({ monthKey: analyticsMonth });
    setTelecallerMonthlyPerformance(result.performance);
  }, [analyticsMonth, token, view]);

  // ---------------------------------------------------------------------------
  // Load telecaller users list
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!session || !token) {
      return;
    }
    if (view !== "pool" && view !== "analytics" && view !== "feedback" && view !== "callbacks") {
      return;
    }
    if (view === "pool" && role !== "Owner" && role !== "Admin") {
      return;
    }

    let active = true;
    const loadTelecallers = async () => {
      try {
        const usersResult = await usersApi.list(token);
        if (!active) {
          return;
        }
        setUsers(
          usersResult.users.filter((item) => {
            if (item.role !== "Telecaller") {
              return false;
            }
            if (view === "pool") {
              return item.isActive;
            }
            return true;
          })
        );
      } catch {
        if (active) {
          setUsers([]);
        }
      }
    };

    void loadTelecallers();

    return () => {
      active = false;
    };
  }, [session, token, view, role]);

  // ---------------------------------------------------------------------------
  // Primary data-loading effect based on view
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!session || !token) {
      return;
    }

    // Superfone is handled by useSuperfoneData
    if (view === "superfone") {
      return;
    }

    const load = async () => {
      try {
        setLoading(true);
        setError(null);

        if (view === "analytics") {
          const [leadResult] = await Promise.all([leadsApi.list(token), reloadTelecallerMonthlyPerformance()]);
          setLeads(leadResult.leads);
          setLeadsHasMore(false);
          setLeadsNextCursor(undefined);
          return;
        }

        if (!isLeadListView) {
          return;
        }

        const listResult = await leadsApi.list(token, {
          status: derivedStatusFilter,
          assignedTo: leadOwnerFilter,
          limit: LEADS_PAGE_SIZE
        });
        setLeads(listResult.leads);
        setLeadsHasMore(Boolean(listResult.nextCursor));
        setLeadsNextCursor(listResult.nextCursor);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load leads.");
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [
    session,
    token,
    view,
    derivedStatusFilter,
    leadOwnerFilter,
    isLeadListView,
    reloadTelecallerMonthlyPerformance
  ]);

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  const onLoadMoreLeads = async () => {
    if (!token || !session || !isLeadListView || !leadsHasMore || !leadsNextCursor || loadingMoreLeads) {
      return;
    }

    setLoadingMoreLeads(true);
    setError(null);
    try {
      const result = await leadsApi.list(token, {
        status: derivedStatusFilter,
        assignedTo: leadOwnerFilter,
        limit: LEADS_PAGE_SIZE,
        cursor: leadsNextCursor
      });
      setLeads((current) => {
        const existingIds = new Set(current.map((item) => item.id));
        const appended = result.leads.filter((item) => !existingIds.has(item.id));
        return [...current, ...appended];
      });
      setLeadsHasMore(Boolean(result.nextCursor));
      setLeadsNextCursor(result.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load more leads.");
    } finally {
      setLoadingMoreLeads(false);
    }
  };

  const onClaimLead = async (id: string) => {
    if (!token) return;
    await run(() => leadsApi.claim(token, id), {
      successMessage: "Lead claimed successfully.",
      fallbackError: "Failed to claim lead.",
      onSuccess: reloadLeadList
    });
  };

  const onCreateLead = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const customerName = String(formData.get("customerName") ?? "");
    const customerPhone = String(formData.get("customerPhone") ?? "");
    const customerEmail = String(formData.get("customerEmail") ?? "");
    const source = String(formData.get("source") ?? "Manual");
    await run(
      () =>
        leadsApi.create(token, {
          customerName,
          customerPhone,
          customerEmail: customerEmail || undefined,
          source
        }),
      {
        successMessage: "Lead created.",
        fallbackError: "Failed to create lead.",
        onSuccess: async () => {
          await reloadLeadList();
          form.reset();
        }
      }
    );
  };

  const onDeleteLead = async (id: string) => {
    if (!token) return;
    const shouldDelete = window.confirm("Delete this lead?");
    if (!shouldDelete) return;

    await run(() => leadsApi.remove(token, id), {
      successMessage: "Lead deleted.",
      fallbackError: "Failed to delete lead.",
      onSuccess: reloadLeadList
    });
  };

  const onImportLeadsWorkbook = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    const form = event.currentTarget;

    const formData = new FormData(form);
    const fileValue = formData.get("excelFile");
    if (!(fileValue instanceof File) || fileValue.size === 0) {
      setError("Select an Excel file to import.");
      return;
    }

    setImporting(true);
    setError(null);
    setSuccessMessage(null);
    setImportSummary(null);

    try {
      const { rows, skippedRows } = await parseLeadWorkbookFile(fileValue, users);
      if (rows.length === 0) {
        setImportSummary({
          importedCount: 0,
          skippedCount: skippedRows.length,
          leads: [],
          skippedRows
        });
        throw new Error("No valid lead rows found in workbook.");
      }

      const importResult = await leadsApi.importFromWorkbook(token, rows);
      const mergedSkippedRows = [...skippedRows, ...importResult.skippedRows];
      const mergedSummary: LeadImportResult = {
        ...importResult,
        skippedRows: mergedSkippedRows,
        skippedCount: mergedSkippedRows.length
      };
      setImportSummary(mergedSummary);

      await reloadLeadList();

      setSuccessMessage(
        `Workbook imported. ${mergedSummary.importedCount} leads added, ${mergedSummary.skippedCount} rows skipped.`
      );
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import workbook.");
    } finally {
      setImporting(false);
    }
  };

  const onDownloadSampleWorkbook = async () => {
    setDownloadingSample(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const { Workbook } = await import("exceljs");
      const workbook = new Workbook();

      const sampleSheet = workbook.addWorksheet("Unassigned");
      sampleSheet.addRow(["customerName", "customerPhone", "customerEmail", "source", "assignedTo"]);
      sampleSheet.addRow(["John Doe", "+1 555-0101", "john@example.com", "Website", ""]);
      sampleSheet.addRow(["Jane Smith", "+1 555-0102", "", "Meta Ads", ""]);

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "leads-import-sample.xlsx";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setSuccessMessage("Sample workbook downloaded.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download sample workbook.");
    } finally {
      setDownloadingSample(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Computed / memoized values
  // ---------------------------------------------------------------------------
  const filteredLeads = useMemo(() => {
    const sourceFiltered = applySourceFilter(leads, sourceFilter);
    if (view === "feedback") {
      return sourceFiltered.filter(hasSubmittedFeedback);
    }
    if (view === "callbacks") {
      return sourceFiltered.filter(isCallbackQueueLead);
    }
    return sourceFiltered;
  }, [leads, sourceFilter, view]);

  const sortedLeads = useMemo(() => {
    return [...filteredLeads].sort((left, right) => {
      if (view === "feedback" || view === "callbacks") {
        return safeTimestamp(getFeedbackTimestamp(right)) - safeTimestamp(getFeedbackTimestamp(left));
      }
      const rankDiff = leadStatusSortRank(left) - leadStatusSortRank(right);
      if (rankDiff !== 0) return rankDiff;
      return safeTimestamp(right.updatedAt) - safeTimestamp(left.updatedAt);
    });
  }, [filteredLeads, view]);

  const statusCounts = useMemo(() => {
    const targetRows = isLeadListView ? filteredLeads : leads;
    const counts = leadStatuses.reduce<Record<LeadStatus, number>>((accumulator, status) => {
      accumulator[status] = targetRows.filter((lead) => lead.status === status).length;
      return accumulator;
    }, {} as Record<LeadStatus, number>);
    return counts;
  }, [filteredLeads, isLeadListView, leads]);

  const analyticsMetrics = useMemo(() => deriveLeadMetrics(leads), [leads]);

  const telecallerPerformance = useMemo(() => {
    const resolveAssignedTelecallerName = (lead: LeadRecord): string | null => {
      return resolveTelecallerName(lead.assignedTo);
    };

    const byTelecaller = new Map<string, TelecallerPerformanceRow>();
    const performanceByTelecaller = new Map(
      telecallerMonthlyPerformance.map((row) => [row.telecallerId, row] as const)
    );

    users.forEach((user) => {
      const monthlyPerformance = performanceByTelecaller.get(user.id) ?? null;
      byTelecaller.set(user.id, {
        telecallerId: user.id,
        telecallerName: user.name,
        assignedCustomers: 0,
        feedbacksSubmitted: 0,
        bookingCount: monthlyPerformance?.bookingCount ?? 0,
        bookedAmount: monthlyPerformance?.bookedAmount ?? 0,
        hasPlan: monthlyPerformance?.hasPlan ?? false,
        targetAmount: monthlyPerformance?.targetAmount ?? 0,
        achievementPercent: monthlyPerformance?.achievementPercent ?? 0,
        highestReachedSlabLabel: monthlyPerformance?.highestReachedSlab
          ? `${monthlyPerformance.highestReachedSlab.thresholdPercent}%`
          : "-",
        estimatedIncentiveTotal: monthlyPerformance?.estimatedIncentiveTotal ?? 0
      });
    });

    if (session?.user.role === "Telecaller" && !byTelecaller.has(session.user.id)) {
      const monthlyPerformance = performanceByTelecaller.get(session.user.id) ?? null;
      byTelecaller.set(session.user.id, {
        telecallerId: session.user.id,
        telecallerName: session.user.name,
        assignedCustomers: 0,
        feedbacksSubmitted: 0,
        bookingCount: monthlyPerformance?.bookingCount ?? 0,
        bookedAmount: monthlyPerformance?.bookedAmount ?? 0,
        hasPlan: monthlyPerformance?.hasPlan ?? false,
        targetAmount: monthlyPerformance?.targetAmount ?? 0,
        achievementPercent: monthlyPerformance?.achievementPercent ?? 0,
        highestReachedSlabLabel: monthlyPerformance?.highestReachedSlab
          ? `${monthlyPerformance.highestReachedSlab.thresholdPercent}%`
          : "-",
        estimatedIncentiveTotal: monthlyPerformance?.estimatedIncentiveTotal ?? 0
      });
    }

    leads.forEach((lead) => {
      const assignedTo = lead.assignedTo?.trim();
      if (!assignedTo) {
        return;
      }

      const existing = byTelecaller.get(assignedTo) ?? {
        telecallerId: assignedTo,
        telecallerName: resolveAssignedTelecallerName(lead) ?? assignedTo,
        assignedCustomers: 0,
        feedbacksSubmitted: 0,
        bookingCount: performanceByTelecaller.get(assignedTo)?.bookingCount ?? 0,
        bookedAmount: performanceByTelecaller.get(assignedTo)?.bookedAmount ?? 0,
        hasPlan: performanceByTelecaller.get(assignedTo)?.hasPlan ?? false,
        targetAmount: performanceByTelecaller.get(assignedTo)?.targetAmount ?? 0,
        achievementPercent: performanceByTelecaller.get(assignedTo)?.achievementPercent ?? 0,
        highestReachedSlabLabel: performanceByTelecaller.get(assignedTo)?.highestReachedSlab
          ? `${performanceByTelecaller.get(assignedTo)!.highestReachedSlab!.thresholdPercent}%`
          : "-",
        estimatedIncentiveTotal: performanceByTelecaller.get(assignedTo)?.estimatedIncentiveTotal ?? 0
      };

      existing.assignedCustomers += 1;
      if (feedbackSubmittedStatuses.includes(lead.status)) {
        existing.feedbacksSubmitted += 1;
      }

      byTelecaller.set(assignedTo, existing);
    });

    return [...byTelecaller.values()].sort((left, right) => {
      const amountDiff = right.bookedAmount - left.bookedAmount;
      if (amountDiff !== 0) return amountDiff;
      const assignedDiff = right.assignedCustomers - left.assignedCustomers;
      if (assignedDiff !== 0) return assignedDiff;
      const feedbackDiff = right.feedbacksSubmitted - left.feedbacksSubmitted;
      if (feedbackDiff !== 0) return feedbackDiff;
      return left.telecallerName.localeCompare(right.telecallerName);
    });
  }, [leads, resolveTelecallerName, session, telecallerMonthlyPerformance, users]);

  // ---------------------------------------------------------------------------
  // Return
  // ---------------------------------------------------------------------------
  return {
    // State
    leads,
    setLeads,
    leadsNextCursor,
    leadsHasMore,
    loading,
    loadingMoreLeads,
    error,
    setError,
    successMessage,
    setSuccessMessage,
    users,
    telecallerMonthlyPerformance,
    importing,
    downloadingSample,
    importSummary,

    // Computed
    filteredLeads,
    sortedLeads,
    statusCounts,
    analyticsMetrics,
    telecallerPerformance,
    resolveTelecallerName,

    // Actions
    reloadLeadList,
    reloadTelecallerMonthlyPerformance,
    onLoadMoreLeads,
    onClaimLead,
    onCreateLead,
    onDeleteLead,
    onImportLeadsWorkbook,
    onDownloadSampleWorkbook
  };
};
