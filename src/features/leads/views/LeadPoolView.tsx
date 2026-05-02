import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LeadRecord, LeadStatus } from "../../../api/types";
import { AsyncContent } from "../../../components/ui/AsyncContent";
import { DataTable, DataTableColumn } from "../../../components/ui/DataTable";
import { DetailPanel } from "../../../components/ui/DetailPanel";
import { FeedbackBannerStack } from "../../../components/ui/FeedbackBanner";
import { SummaryCards, SummaryCardItem } from "../../../components/ui/SummaryCards";
import { useAuth } from "../../auth/auth-context";
import {
  formatDateTime,
  resolveLeadStatusLabel,
  toWhatsAppHref
} from "../helpers";
import { leadStatuses } from "../constants";
import { useLeadsData } from "../hooks/useLeadsData";
import { useLeadFeedback } from "../hooks/useLeadFeedback";
import { readSearchParam, updateSearchParams } from "../../../lib/search-params";
import type { FeedbackOutcome } from "../types";
import { callbackQueueStatuses } from "../constants";
import { LeadDetailPopup } from "../components/LeadDetailPopup";

export const LeadPoolView = () => {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [popupLeadId, setPopupLeadId] = useState<string | null>(null);
  const [showAddContact, setShowAddContact] = useState(false);
  const [showImportData, setShowImportData] = useState(false);

  const closeOnEscape = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") {
      setShowAddContact(false);
      setShowImportData(false);
    }
  }, []);

  useEffect(() => {
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [closeOnEscape]);

  const role = session?.user.role;
  const token = session?.token;

  const leadsData = useLeadsData({ view: "pool", token, session, role });
  const {
    sortedLeads,
    statusCounts,
    loading,
    loadingMoreLeads,
    error,
    successMessage,
    leadsHasMore,
    importing,
    downloadingSample,
    importSummary,
    users,
    resolveTelecallerName,
    onLoadMoreLeads,
    onClaimLead,
    onCreateLead,
    onDeleteLead,
    onImportLeadsWorkbook,
    onDownloadSampleWorkbook,
    reloadLeadList,
    leads,
    setLeads,
    setError,
    setSuccessMessage
  } = leadsData;

  const [selectedLead] = [null as LeadRecord | null];

  const feedback = useLeadFeedback({
    token,
    leads,
    sortedLeads,
    selectedLead,
    view: "pool",
    reloadLeadList,
    setLeads,
    setError,
    setSuccessMessage,
    setLoading: () => {}
  });

  const {
    activeFeedbackLead,
    feedbackOutcome,
    setFeedbackOutcome,
    feedbackNotes,
    setFeedbackNotes,
    feedbackFollowUp,
    setFeedbackFollowUp,
    feedbackAction,
    setFeedbackAction,
    openFeedback,
    closeFeedback,
    submitFeedback
  } = feedback;

  const statusFilter = (readSearchParam(searchParams, "status") as LeadStatus | "") || null;
  const sourceFilter = readSearchParam(searchParams, "source") || null;

  const patchSearchParams = (patch: Record<string, string | null | undefined>) => {
    setSearchParams(updateSearchParams(searchParams, patch));
  };

  const resolveAssignedTelecallerName = (lead: LeadRecord): string | null =>
    resolveTelecallerName(lead.assignedTo);

  const canSubmitFeedbackForLead = (lead: LeadRecord): boolean =>
    Boolean(session && role === "Telecaller" && lead.assignedTo?.trim() === session.user.id);

  const isReturningLead = (lead: LeadRecord): boolean => {
    if (!lead.customerPhone) return false;
    const normalized = lead.customerPhone.replace(/\D/g, "");
    return leads.filter((l) => l.id !== lead.id && l.customerPhone?.replace(/\D/g, "") === normalized).length > 0;
  };

  const totalAssignedLeads = statusCounts.Assigned;

  const summaryItems: SummaryCardItem[] = [
    { id: "pending", label: "Pending", value: String(statusCounts.Pending), tone: "warning" },
    { id: "assigned", label: "Total Assigned", value: String(totalAssignedLeads), tone: "info" },
    { id: "completed", label: "Completed", value: String(statusCounts.Completed), tone: "success" },
    { id: "callbacks", label: "Callbacks", value: String(statusCounts.Callback), tone: "critical" }
  ];

  const columns: DataTableColumn<LeadRecord>[] = useMemo(
    () => [
      {
        key: "name",
        header: "Customer",
        render: (lead) => (
          <div>
            <div className="flex items-center gap-2">
              <p>{lead.customerName}</p>
              {isReturningLead(lead) ? (
                <span
                  className="flex h-4 w-4 items-center justify-center rounded-full bg-info/20 text-[10px] font-bold text-info"
                  title="Returning Lead"
                >
                  {"↺"}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted">{lead.customerPhone}</p>
          </div>
        )
      },
      { key: "source", header: "Source", render: (lead) => lead.source },
      { key: "status", header: "Status", render: (lead) => resolveLeadStatusLabel(lead) },
      { key: "telecaller", header: "Telecaller", render: (lead) => resolveAssignedTelecallerName(lead) ?? "-" },
      { key: "updated", header: "Updated", render: (lead) => formatDateTime(lead.updatedAt) },
      {
        key: "actions",
        header: "Actions",
        render: (lead) => {
          const canClaimLead = role === "Telecaller" && resolveLeadStatusLabel(lead) === "Not Assigned";
          return (
            <div className="flex flex-wrap gap-2">
              {canSubmitFeedbackForLead(lead) ? (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openFeedback(lead); }}
                  className="rounded-md border border-warning/45 bg-warning/10 px-2 py-1 text-xs font-semibold text-warning"
                >
                  Feedback
                </button>
              ) : null}
              {role === "Owner" || role === "Admin" ? (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); void onDeleteLead(lead.id); }}
                  disabled={loading}
                  className="ui-btn ui-btn-danger min-h-8 px-2 py-1 text-xs disabled:opacity-70"
                >
                  Delete
                </button>
              ) : null}
              {canClaimLead ? (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); void onClaimLead(lead.id); }}
                  disabled={loading}
                  className="rounded-md border border-accent/45 bg-accent/10 px-2 py-1 text-xs font-semibold text-accent disabled:opacity-70"
                >
                  Claim
                </button>
              ) : null}
            </div>
          );
        }
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [role, loading, leads, session]
  );

  if (!session) return null;

  return (
    <>
      <div className="mb-3 space-y-3">
        <FeedbackBannerStack error={error} success={successMessage} />
      </div>

      <SummaryCards items={summaryItems} />

      {/* Status filter + action buttons toolbar */}
      <div className="ui-toolbar py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => patchSearchParams({ status: null })}
            className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
              !statusFilter ? "border-accent/45 bg-accent/10 text-accent" : "border-border bg-panel text-text"
            }`}
          >
            All
          </button>
          {leadStatuses.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => patchSearchParams({ status })}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                statusFilter === status ? "border-accent/45 bg-accent/10 text-accent" : "border-border bg-panel text-text"
              }`}
            >
              {status} ({statusCounts[status] ?? 0})
            </button>
          ))}
          {sourceFilter ? (
            <button
              type="button"
              onClick={() => patchSearchParams({ source: null })}
              className="rounded-lg border border-critical/45 bg-critical/10 px-3 py-1.5 text-sm font-medium text-critical"
            >
              Source: {sourceFilter} x
            </button>
          ) : null}

          {(role === "Owner" || role === "Admin") ? (
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddContact(true)}
                className="rounded-lg border border-accent/45 bg-accent/10 px-3 py-1.5 text-sm font-semibold text-accent"
              >
                + Add Contact
              </button>
              <button
                type="button"
                onClick={() => setShowImportData(true)}
                className="rounded-lg border border-info/45 bg-info/10 px-3 py-1.5 text-sm font-semibold text-info"
              >
                Import Data
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Add Contact popup */}
      {showAddContact ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 py-8 backdrop-blur-sm" onClick={() => setShowAddContact(false)}>
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">Add Contact</h2>
              <button type="button" onClick={() => setShowAddContact(false)} className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-panel hover:text-text">X</button>
            </div>
            <form
              className="grid grid-cols-1 gap-3"
              onSubmit={(e) => { onCreateLead(e); setShowAddContact(false); }}
            >
              <input className="ui-field min-h-10" name="customerName" placeholder="Customer name" required />
              <input className="ui-field min-h-10" name="customerPhone" placeholder="Phone" required />
              <input className="ui-field min-h-10" name="customerEmail" placeholder="Email (optional)" />
              <input className="ui-field min-h-10" name="source" placeholder="Source" defaultValue="Manual" required />
              <button type="submit" className="ui-btn ui-btn-primary mt-1">
                Add Lead
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {/* Import Data popup */}
      {showImportData ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 py-8 backdrop-blur-sm" onClick={() => setShowImportData(false)}>
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">Import Excel Tabs</h2>
              <button type="button" onClick={() => setShowImportData(false)} className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-panel hover:text-text">X</button>
            </div>
            <form className="space-y-3" onSubmit={onImportLeadsWorkbook}>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Excel File
                <input className="ui-field min-h-10" name="excelFile" type="file" accept=".xlsx,.xls,.csv" required />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={importing}
                  className="rounded-lg border border-info/45 bg-info/10 px-3 py-2 text-sm font-semibold text-info disabled:opacity-70"
                >
                  {importing ? "Importing..." : "Import Workbook"}
                </button>
                <button
                  type="button"
                  onClick={() => void onDownloadSampleWorkbook()}
                  disabled={downloadingSample}
                  className="rounded-lg border border-border bg-panel px-3 py-2 text-sm font-semibold text-text disabled:opacity-70"
                >
                  {downloadingSample ? "Downloading..." : "Download Sample"}
                </button>
              </div>
              <p className="text-xs text-muted">
                Use one tab per telecaller. Tab name must match telecaller name, email, or id. Required columns: customerName and
                customerPhone.
              </p>
              <p className="text-xs text-muted">
                Optional columns: customerEmail, source, assignedTo. If assignedTo is missing, tab name decides assignee.
              </p>
            </form>
            {importSummary ? (
              <div className="mt-4 rounded-xl border border-border bg-panel p-3">
                <p className="text-sm font-semibold text-text">
                  Import Summary: {importSummary.importedCount} imported, {importSummary.skippedCount} skipped
                </p>
                {importSummary.skippedRows.length > 0 ? (
                  <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-xs text-muted">
                    {importSummary.skippedRows.slice(0, 20).map((item, index) => (
                      <li key={`${item.sheetName}-${item.rowNumber}-${index}`}>
                        {item.sheetName} row {item.rowNumber}: {item.reason}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Active feedback panel */}
      {activeFeedbackLead ? (
        <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr,0.85fr]">
          <DetailPanel title="Call Feedback">
            <div className="space-y-3">
              <div className="rounded-lg border border-border bg-panel px-3 py-3">
                <p className="text-base font-semibold text-text">{activeFeedbackLead.customerName}</p>
                <p className="mt-1 text-sm text-muted">{activeFeedbackLead.customerPhone}</p>
                <p className="mt-2 text-xs uppercase tracking-[0.08em] text-muted">
                  Assigned Telecaller: {resolveAssignedTelecallerName(activeFeedbackLead) ?? "Unassigned"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeFeedbackLead.customerPhone ? (
                  <a href={`tel:${activeFeedbackLead.customerPhone}`} className="ui-btn ui-btn-info min-h-8 px-3 py-1.5 text-xs">
                    Call Customer
                  </a>
                ) : null}
                {toWhatsAppHref(activeFeedbackLead.customerPhone) ? (
                  <a
                    href={toWhatsAppHref(activeFeedbackLead.customerPhone)!}
                    target="_blank"
                    rel="noreferrer"
                    className="ui-btn ui-btn-success min-h-8 px-3 py-1.5 text-xs"
                  >
                    WhatsApp
                  </a>
                ) : null}
              </div>
            </div>
          </DetailPanel>

          <DetailPanel title="Submit Call Outcome">
            <form className="space-y-3" onSubmit={submitFeedback}>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Outcome
                <select
                  className="ui-field min-h-10"
                  value={feedbackOutcome}
                  onChange={(e) => setFeedbackOutcome(e.target.value as FeedbackOutcome)}
                >
                  <option value="Completed">Completed</option>
                  <option value="Callback">Callback</option>
                  <option value="NotInterested">Not Interested</option>
                  <option value="NoAnswer">Not Answered</option>
                </select>
              </label>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Notes
                <textarea
                  className="ui-field min-h-10"
                  rows={4}
                  value={feedbackNotes}
                  onChange={(e) => setFeedbackNotes(e.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Next Action
                <input className="ui-field min-h-10" value={feedbackAction} onChange={(e) => setFeedbackAction(e.target.value)} />
              </label>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Follow-up Date
                <input
                  className="ui-field min-h-10"
                  type="datetime-local"
                  value={feedbackFollowUp}
                  onChange={(e) => setFeedbackFollowUp(e.target.value)}
                />
              </label>
              {callbackQueueStatuses.includes(feedbackOutcome) ? (
                <p className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-warning">
                  This outcome will also place the lead in the Callbacks section for follow-up tracking.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={closeFeedback}
                  className="rounded-lg border border-border bg-panel px-3 py-1.5 text-sm font-semibold text-text"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-lg border border-success/45 bg-success/10 px-3 py-1.5 text-sm font-semibold text-success disabled:opacity-70"
                >
                  Submit feedback
                </button>
              </div>
            </form>
          </DetailPanel>
        </div>
      ) : null}

      {/* Data table */}
      <AsyncContent
        loading={loading && sortedLeads.length === 0}
        error={!sortedLeads.length ? error : null}
        isEmpty={!loading && !error && sortedLeads.length === 0}
        emptyTitle="No leads found"
        emptyDescription="Adjust the status or source filters, or add new leads to populate this view."
        loadingTitle="Loading leads"
        loadingDescription="Refreshing lead ownership, status, and source filters."
        onRetry={() => void reloadLeadList()}
      >
        <DataTable columns={columns} rows={sortedLeads} rowKey={(lead) => lead.id} emptyMessage="No leads found for current filters." onRowClick={(lead) => setPopupLeadId(lead.id)} />
        {leadsHasMore ? (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => void onLoadMoreLeads()}
              disabled={loadingMoreLeads}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-text disabled:opacity-60"
            >
              {loadingMoreLeads ? "Loading..." : "Load More"}
            </button>
          </div>
        ) : null}
      </AsyncContent>

      <LeadDetailPopup leadId={popupLeadId} onClose={() => setPopupLeadId(null)} />
    </>
  );
};
