import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useShift } from "./hooks/useShift";
import { useTransactionHistory, filterToday, TransactionHistoryRecord } from "./hooks/useTransactionHistory";

const formatDate = (dateStr?: string) => {
  if (!dateStr) return "-";
  try {
    return new Date(dateStr).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "-";
  }
};

const formatCurrency = (amount?: number) => {
  if (amount == null) return "";
  return `₹${amount.toLocaleString("en-IN")}`;
};

type HistoryTab = "pending" | "completed";

export const HistoryView = () => {
  const { selectedLocation } = useShift();
  const [activeTab, setActiveTab] = useState<HistoryTab>("pending");
  const [todayOnly, setTodayOnly] = useState(true);

  const { records: pendingRecords, loading: pendingLoading, error: pendingError } = useTransactionHistory(selectedLocation, "pending");
  const { records: completedRecords, loading: completedLoading, error: completedError } = useTransactionHistory(selectedLocation, "completed");

  const records = activeTab === "pending" ? pendingRecords : completedRecords;
  const loading = activeTab === "pending" ? pendingLoading : completedLoading;
  const error = activeTab === "pending" ? pendingError : completedError;

  const filteredRecords = useMemo(() => {
    if (!todayOnly) return records;
    return filterToday(records);
  }, [records, todayOnly]);

  const todayPendingCount = useMemo(() => filterToday(pendingRecords).length, [pendingRecords]);
  const todayCompletedCount = useMemo(() => filterToday(completedRecords).length, [completedRecords]);

  return (
    <div className="flex flex-col gap-4">
      {/* Header row */}
      <div className="flex items-center justify-between">
        {selectedLocation ? (
          <p className="text-xs text-white/40">
            <span className="text-white/60">{selectedLocation}</span>
          </p>
        ) : (
          <p className="text-xs text-white/40">No location selected.</p>
        )}
        <button
          type="button"
          onClick={() => setTodayOnly((v) => !v)}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition-all ${
            todayOnly
              ? "border-[#FF6B35]/40 bg-[#FF6B35]/15 text-[#FF6B35]"
              : "border-white/10 text-white/40 hover:text-white/60"
          }`}
        >
          {todayOnly ? "Today" : "All time"}
        </button>
      </div>

      {/* Segmented control */}
      <div className="flex gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
        {(["pending", "completed"] as HistoryTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-all ${
              activeTab === tab
                ? tab === "pending"
                  ? "bg-[#FF8F35]/20 text-[#FF8F35] shadow"
                  : "bg-[#00C853]/20 text-[#00C853] shadow"
                : "text-white/40 hover:text-white/60"
            }`}
          >
            <span className="capitalize">{tab}</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                tab === "pending"
                  ? "bg-[#FF8F35]/20 text-[#FF8F35]"
                  : "bg-[#00C853]/20 text-[#00C853]"
              }`}
            >
              {todayOnly
                ? (tab === "pending" ? todayPendingCount : todayCompletedCount)
                : (tab === "pending" ? pendingRecords.length : completedRecords.length)}
            </span>
          </button>
        ))}
      </div>

      {/* Loading */}
      {loading ? (
        <div className="flex h-40 items-center justify-center text-sm text-white/40">
          <svg className="mr-2 size-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          Loading {activeTab} transactions...
        </div>
      ) : null}

      {/* Error */}
      {error ? (
        <div className="rounded-xl border border-[#FF1744]/30 bg-[#FF1744]/10 px-4 py-3 text-sm text-[#FF1744]">
          {error}
        </div>
      ) : null}

      {/* Empty state */}
      {!loading && !error && filteredRecords.length === 0 ? (
        <div className="flex h-40 flex-col items-center justify-center gap-2 text-white/40">
          <span className="text-sm">
            {todayOnly
              ? `No ${activeTab} transactions today.`
              : activeTab === "pending"
                ? "No pending transactions."
                : "No completed transactions."}
          </span>
        </div>
      ) : null}

      {/* Records */}
      {!loading && filteredRecords.length > 0 ? (
        <div className="flex flex-col gap-2">
          {filteredRecords.map((record, index) => (
            <TransactionCard key={record.id} record={record} tab={activeTab} index={index} />
          ))}
        </div>
      ) : null}
    </div>
  );
};

const TransactionCard = ({
  record,
  tab,
  index
}: {
  record: TransactionHistoryRecord;
  tab: HistoryTab;
  index: number;
}) => {
  const dateStr = record.transactionDate ?? record.createdAt;
  const itemsSummary = record.items.map((it) => `${it.itemName} ×${it.quantity}`).join(", ");

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.03 }}
      className="rounded-xl border border-white/10 bg-[#1A1A2E]/80 px-4 py-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-mono text-sm font-semibold text-[#FF8F66]">
            {record.invoiceNumber ?? record.id}
          </p>
          {record.customerName ? (
            <p className="mt-0.5 text-xs text-white/60">{record.customerName}</p>
          ) : null}
          <p className="mt-0.5 text-xs text-white/40 truncate">{itemsSummary}</p>
          {record.totalAmount != null ? (
            <p className="mt-0.5 text-xs font-medium text-white/50">{formatCurrency(record.totalAmount)}</p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          {tab === "pending" ? (
            <span className="inline-flex items-center rounded-full bg-[#FF8F35]/15 px-2 py-0.5 text-xs font-semibold text-[#FF8F35]">
              {record.usedSerials}/{record.totalSerials} used
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full bg-[#00C853]/15 px-2 py-0.5 text-xs font-semibold text-[#00C853]">
              {record.totalSerials} serials
            </span>
          )}
          <p className="mt-1 text-xs text-white/30">{formatDate(dateStr)}</p>
        </div>
      </div>
    </motion.div>
  );
};
