// A² Scanner — SerialSelector: shows select-all/deselect controls

interface SerialSelectorProps {
  total: number;
  validCount: number;
  selectedCount: number;
  onSelectAll: () => void;
  onDeselectAll: () => void;
}

export const SerialSelector = ({
  total,
  validCount,
  selectedCount,
  onSelectAll,
  onDeselectAll,
}: SerialSelectorProps) => {
  const allSelected = selectedCount === validCount && validCount > 0;

  return (
    <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-4 py-2.5">
      <p className="text-sm text-white/60">
        <span className="font-semibold text-white">{selectedCount}</span> of{" "}
        <span className="font-semibold text-white">{total}</span> selected
        {" — "}
        <span className="text-[#00C853]">{validCount} valid</span>
      </p>
      {validCount > 0 && (
        <button
          type="button"
          onClick={allSelected ? onDeselectAll : onSelectAll}
          className="text-xs font-medium text-[#FF8F66] hover:text-[#FF6B35]"
        >
          {allSelected ? "Deselect All" : "Select All Valid"}
        </button>
      )}
    </div>
  );
};
