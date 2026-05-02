// A² Scanner — ManualBillingInput component

import { FormEvent, useState } from "react";
import { motion } from "framer-motion";

interface ManualBillingInputProps {
  onSubmit: (billingId: string) => void;
  loading: boolean;
}

export const ManualBillingInput = ({ onSubmit, loading }: ManualBillingInputProps) => {
  const [billingId, setBillingId] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (billingId.trim()) {
      onSubmit(billingId.trim());
    }
  };

  return (
    <motion.form
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      onSubmit={handleSubmit}
      className="flex gap-2"
    >
      <input
        type="text"
        value={billingId}
        onChange={(e) => setBillingId(e.target.value)}
        placeholder="Enter Billing ID manually..."
        disabled={loading}
        className="flex-1 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-[#FF6B35]/50 focus:outline-none disabled:opacity-50"
      />
      <button
        type="submit"
        disabled={loading || !billingId.trim()}
        className="rounded-xl bg-gradient-to-r from-[#FF6B35] to-[#FF8F66] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#FF6B35]/25 transition-all hover:shadow-[#FF6B35]/40 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Look Up
      </button>
    </motion.form>
  );
};
