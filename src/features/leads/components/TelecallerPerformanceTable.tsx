import type { TelecallerPerformanceRow } from "../types";
import { formatCurrency } from "../helpers";
import { DataTable } from "../../../components/ui/DataTable";

interface TelecallerPerformanceTableProps {
  rows: TelecallerPerformanceRow[];
}

export const TelecallerPerformanceTable = ({ rows }: TelecallerPerformanceTableProps) => (
  <DataTable
    columns={[
      { key: "telecallerName", header: "Telecaller Name", render: (row) => row.telecallerName },
      { key: "assignedCustomers", header: "Customers Assigned", render: (row) => row.assignedCustomers },
      { key: "feedbacksSubmitted", header: "Feedbacks Submitted", render: (row) => row.feedbacksSubmitted },
      { key: "bookingCount", header: "Bookings", render: (row) => row.bookingCount },
      { key: "bookedAmount", header: "Booked Amount", render: (row) => formatCurrency(row.bookedAmount) },
      { key: "targetAmount", header: "Target", render: (row) => (row.hasPlan ? formatCurrency(row.targetAmount) : "-") },
      {
        key: "achievementPercent",
        header: "Progress",
        render: (row) => (row.hasPlan ? `${Math.round(row.achievementPercent)}%` : "-")
      },
      { key: "highestReachedSlabLabel", header: "Current Slab", render: (row) => row.highestReachedSlabLabel },
      {
        key: "estimatedIncentiveTotal",
        header: "Estimated Incentive",
        render: (row) => formatCurrency(row.estimatedIncentiveTotal)
      }
    ]}
    rows={rows}
    rowKey={(row) => row.telecallerId}
    emptyMessage="No telecaller assignments found."
  />
);
