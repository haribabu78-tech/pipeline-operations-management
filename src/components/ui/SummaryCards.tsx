import { KpiCard } from "./KpiCard";

export interface SummaryCardItem {
  id: string;
  label: string;
  value: string;
  tone: "success" | "warning" | "critical" | "info" | "muted";
}

export const SummaryCards = ({ items }: { items: SummaryCardItem[] }) => (
  <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
    {items.map((item) => (
      <KpiCard key={item.id} label={item.label} value={item.value} tone={item.tone} />
    ))}
  </section>
);
