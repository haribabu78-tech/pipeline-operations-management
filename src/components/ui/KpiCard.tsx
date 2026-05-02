import { memo } from "react";
import { motion } from "framer-motion";
import { StatusBadge } from "./StatusBadge";

type Tone = "success" | "warning" | "critical" | "info" | "muted";

export interface KpiCardProps {
  label: string;
  value: string;
  tone: Tone;
}

export const KpiCard = memo(({ label, value, tone }: KpiCardProps) => (
  <motion.article
    layout
    initial={{ opacity: 0, y: 12 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.24, ease: "easeOut" }}
    className="relative rounded-xl border border-border/45 bg-panel p-4 shadow-sm"
  >
    <StatusBadge tone={tone} className="ui-status-anchor" />
    <div className="pr-24">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</p>
    </div>
    <p className="mt-2.5 font-display text-3xl font-semibold leading-none tracking-tight text-text lg:text-4xl">{value}</p>
  </motion.article>
));

