import { FormEvent } from "react";

interface LeadCreateFormProps {
  onCreateLead: (event: FormEvent<HTMLFormElement>) => void;
}

export const LeadCreateForm = ({ onCreateLead }: LeadCreateFormProps) => (
  <form className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface p-3 md:grid-cols-5" onSubmit={onCreateLead}>
    <input className="ui-field min-h-10" name="customerName" placeholder="Customer name" required />
    <input className="ui-field min-h-10" name="customerPhone" placeholder="Phone" required />
    <input className="ui-field min-h-10" name="customerEmail" placeholder="Email (optional)" />
    <input className="ui-field min-h-10" name="source" placeholder="Source" defaultValue="Manual" required />
    <button type="submit" className="ui-btn ui-btn-primary">
      Add Lead
    </button>
  </form>
);
