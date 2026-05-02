import { FormEvent } from "react";
import type { LeadImportResult } from "../../../api/types";

interface LeadImportFormProps {
  importing: boolean;
  downloadingSample: boolean;
  importSummary: LeadImportResult | null;
  onImportLeadsWorkbook: (event: FormEvent<HTMLFormElement>) => void;
  onDownloadSampleWorkbook: () => void;
}

export const LeadImportForm = ({
  importing,
  downloadingSample,
  importSummary,
  onImportLeadsWorkbook,
  onDownloadSampleWorkbook
}: LeadImportFormProps) => (
  <>
    <form className="rounded-xl border border-border bg-surface p-3" onSubmit={onImportLeadsWorkbook}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr,auto,auto] md:items-end">
        <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
          Import Excel Tabs
          <input
            className="ui-field min-h-10"
            name="excelFile"
            type="file"
            accept=".xlsx,.xls,.csv"
            required
          />
        </label>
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
      <p className="mt-2 text-xs text-muted">
        Use one tab per telecaller. Tab name must match telecaller name, email, or id. Required columns: customerName and
        customerPhone.
      </p>
      <p className="mt-1 text-xs text-muted">
        Optional columns: customerEmail, source, assignedTo. If assignedTo is missing, tab name decides assignee.
      </p>
    </form>

    {importSummary ? (
      <div className="rounded-xl border border-border bg-surface p-3">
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
  </>
);
