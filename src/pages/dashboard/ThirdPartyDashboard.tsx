import { FormEvent, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { VendorDetailsPayload, VendorDetailsRecord, VendorRegistrationRecord } from "../../api/types";
import { vendorDetailsApi } from "../../api/vendor-details";
import { vendorRegistrationApi } from "../../api/vendor-registration";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { DetailPanel } from "../../components/ui/DetailPanel";
import { SummaryCardItem, SummaryCards } from "../../components/ui/SummaryCards";
import { useAuth } from "../../features/auth/auth-context";
import { rolePathMap } from "../../features/dashboard/role-config";

interface VendorFormState {
  particular: string;
  vendorName: string;
  mobileNumber: string;
  email: string;
  preferredActivity: string;
  priceInclusiveGst: string;
  revenueShare: string;
  address: string;
  bankAccountNumber: string;
  bankName: string;
  ifscCode: string;
  branch: string;
}

const createEmptyForm = (): VendorFormState => ({
  particular: "",
  vendorName: "",
  mobileNumber: "",
  email: "",
  preferredActivity: "",
  priceInclusiveGst: "",
  revenueShare: "",
  address: "",
  bankAccountNumber: "",
  bankName: "",
  ifscCode: "",
  branch: ""
});

const toPayload = (form: VendorFormState): VendorDetailsPayload => ({
  particular: form.particular.trim(),
  vendorName: form.vendorName.trim(),
  mobileNumber: form.mobileNumber.trim(),
  email: form.email.trim(),
  preferredActivity: form.preferredActivity.trim(),
  priceInclusiveGst: Number(form.priceInclusiveGst),
  revenueShare: Number(form.revenueShare),
  address: form.address.trim(),
  bankAccountNumber: form.bankAccountNumber.trim(),
  bankName: form.bankName.trim(),
  ifscCode: form.ifscCode.trim(),
  branch: form.branch.trim()
});

const mobilePattern = /^(?:\+91)?[6-9]\d{9}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ifscPattern = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const bankAccountPattern = /^\d{9,18}$/;

const validateForm = (form: VendorFormState): string | null => {
  if (!form.particular.trim()) return "Particular is required.";
  if (!form.vendorName.trim()) return "Name of the Vendor is required.";
  const mobileDigits = form.mobileNumber.replace(/\D+/g, "");
  const normalizedMobile = mobileDigits.length === 12 && mobileDigits.startsWith("91") ? mobileDigits.slice(2) : mobileDigits;
  if (!mobilePattern.test(normalizedMobile)) return "Enter a valid 10-digit Indian mobile number.";
  if (!emailPattern.test(form.email.trim())) return "Enter a valid email address.";
  if (!form.preferredActivity.trim()) return "Preferred Activity is required.";
  const price = Number(form.priceInclusiveGst);
  if (!Number.isFinite(price) || price < 0) return "Price Inclusive GST must be a valid non-negative number.";
  const revenueShare = Number(form.revenueShare);
  if (!Number.isFinite(revenueShare) || revenueShare < 0 || revenueShare > 100) return "Revenue Share must be a valid percentage between 0 and 100.";
  if (!form.address.trim()) return "Address is required.";
  if (!bankAccountPattern.test(form.bankAccountNumber.replace(/\s+/g, ""))) return "Bank Account Number must contain 9 to 18 digits.";
  if (!form.bankName.trim()) return "Bank Name is required.";
  if (!ifscPattern.test(form.ifscCode.trim().toUpperCase())) return "Enter a valid IFSC code.";
  if (!form.branch.trim()) return "Branch is required.";
  return null;
};

const ReadOnlyField = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl border border-border/60 bg-surface/35 p-3">
    <p className="text-xs uppercase tracking-[0.08em] text-muted">{label}</p>
    <p className="mt-1 text-sm font-medium text-text break-words">{value}</p>
  </div>
);

const branchLabel = (id: string) =>
  id === "0" ? "Vizag" : id === "1" ? "Kakinada" : id === "2" ? "Rajahmundry" : id || "—";

const ThirdPartyDashboard = () => {
  const { session } = useAuth();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [vendorRecord, setVendorRecord] = useState<VendorDetailsRecord | null>(null);
  const [registrationRecord, setRegistrationRecord] = useState<VendorRegistrationRecord | null>(null);
  const [form, setForm] = useState<VendorFormState>(createEmptyForm());

  useEffect(() => {
    if (!session || session.user.role !== "ThirdParty") return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      vendorDetailsApi.getMine(session.token).catch(() => null),
      vendorRegistrationApi.getMine(session.token).catch(() => null)
    ]).then(([vd, reg]) => {
      if (cancelled) return;
      setVendorRecord(vd);
      setRegistrationRecord(reg);
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => { cancelled = true; };
  }, [session]);

  if (!session) return <Navigate replace to="/login" />;
  if (session.user.role !== "ThirdParty") return <Navigate replace to={rolePathMap[session.user.role]} />;

  const bannerState = location.state as { vendorRequired?: boolean } | undefined;
  const vendorSubmitted = Boolean(vendorRecord);

  // Portal-registered users who have been approved
  if (!loading && registrationRecord) {
    return (
      <ModulePageLayout
        moduleTab="Dashboard"
        title="Partner Dashboard"
        subtitle="Welcome to A Square GoKarting partner operations."
        breadcrumbs={["Pipeline", "Dashboard", "Third Party"]}
      >
        {/* Welcome Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-info/20 bg-panel/70 p-6 shadow-panel backdrop-blur-xl lg:p-8">
          <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-info/5 blur-3xl" />
          <div className="relative">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-info/30 bg-info/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-info">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-info opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-info" />
              </span>
              Partner Account Active
            </div>

            <h3 className="font-display text-4xl font-bold tracking-tight text-text lg:text-5xl">
              Welcome to A Square Entertainment
            </h3>
            <p className="mt-3 max-w-xl text-base text-muted">
              Your vendor account has been approved and activated. You now have access to your partner dashboard and operational visibility.
            </p>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 max-w-lg">
              <div className="rounded-2xl border border-border/50 bg-surface/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted">Vendor Name</p>
                <p className="mt-1.5 text-xl font-bold text-text">{registrationRecord.vendorName}</p>
              </div>
              <div className="rounded-2xl border border-border/50 bg-surface/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted">Company Name</p>
                <p className="mt-1.5 text-xl font-bold text-text">{registrationRecord.companyName}</p>
              </div>
            </div>

            <p className="mt-5 text-xs text-muted">
              Branch: <span className="font-semibold text-text">{branchLabel(registrationRecord.branchId)}</span>
              {registrationRecord.reviewedAt
                ? ` · Approved on ${new Date(registrationRecord.reviewedAt).toLocaleDateString()}`
                : ""}
            </p>
          </div>
        </section>

        <div className="rounded-xl border border-border/40 bg-surface/40 px-4 py-3 text-xs text-muted">
          To view your complete vendor registration details including banking information, visit{" "}
          <span className="font-semibold text-text">Settings → Profile</span>.
        </div>
      </ModulePageLayout>
    );
  }

  // Legacy flow — old-style vendor details form / read-only display
  const summaryItems: SummaryCardItem[] = [
    {
      id: "vendor-status",
      label: "Vendor Registration",
      value: vendorSubmitted ? "Submitted" : loading ? "Checking" : "Pending",
      tone: vendorSubmitted ? "success" : "warning"
    },
    {
      id: "review-status",
      label: "Edit Access",
      value: vendorSubmitted ? "Locked" : "Open",
      tone: vendorSubmitted ? "info" : "muted"
    },
    {
      id: "submission-date",
      label: "Submitted On",
      value: vendorRecord?.submittedAt ? new Date(vendorRecord.submittedAt).toLocaleString() : "Not submitted",
      tone: vendorRecord?.submittedAt ? "info" : "muted"
    },
    {
      id: "owner-note",
      label: "Update Mode",
      value: vendorSubmitted ? "Owner/Admin request required" : "Initial submission",
      tone: vendorSubmitted ? "warning" : "info"
    }
  ];

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || vendorSubmitted) return;
    setError(null);
    setSuccess(null);
    const validationError = validateForm(form);
    if (validationError) { setError(validationError); return; }
    setSaving(true);
    try {
      const created = await vendorDetailsApi.submit(session.token, toPayload(form));
      setVendorRecord(created);
      setSuccess("Vendor details submitted successfully. Further edits require Owner/Admin review.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to submit vendor details.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModulePageLayout
      moduleTab="Dashboard"
      title="Vendor Registration"
      subtitle="Complete your vendor profile to unlock Third Party operations in Pipeline."
      breadcrumbs={["Pipeline", "Dashboard", "Third Party", "Vendor Registration"]}
    >
      {bannerState?.vendorRequired ? (
        <p className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-sm text-warning">
          Please complete Vendor Registration before accessing other sections.
        </p>
      ) : null}
      {error ? <p className="rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical">{error}</p> : null}
      {success ? <p className="rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-sm text-success">{success}</p> : null}

      <SummaryCards items={summaryItems} />

      <DetailPanel title={vendorSubmitted ? "Submitted Vendor Details" : "Vendor Details Form"}>
        {loading ? (
          <p className="text-sm text-muted">Loading vendor profile...</p>
        ) : vendorRecord ? (
          <div className="space-y-4">
            <p className="rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
              Vendor details are locked after submission. Contact Owner/Admin if you need updates.
            </p>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <ReadOnlyField label="Particular" value={vendorRecord.particular} />
              <ReadOnlyField label="Name of the Vendor" value={vendorRecord.vendorName} />
              <ReadOnlyField label="Mobile Number" value={vendorRecord.mobileNumber} />
              <ReadOnlyField label="Email" value={vendorRecord.email} />
              <ReadOnlyField label="Preferred Activity" value={vendorRecord.preferredActivity} />
              <ReadOnlyField label="Price Inclusive GST" value={`${vendorRecord.priceInclusiveGst}`} />
              <ReadOnlyField label="Revenue Share" value={`${vendorRecord.revenueShare}%`} />
              <ReadOnlyField label="Address" value={vendorRecord.address} />
              <ReadOnlyField label="Bank Account Number" value={vendorRecord.bankAccountNumber} />
              <ReadOnlyField label="Bank Name" value={vendorRecord.bankName} />
              <ReadOnlyField label="IFSC Code" value={vendorRecord.ifscCode} />
              <ReadOnlyField label="Branch" value={vendorRecord.branch} />
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm text-muted">
                Particular
                <input className="ui-field mt-1 w-full" value={form.particular} onChange={(e) => setForm((c) => ({ ...c, particular: e.target.value }))} required />
              </label>
              <label className="text-sm text-muted">
                Name of the Vendor
                <input className="ui-field mt-1 w-full" value={form.vendorName} onChange={(e) => setForm((c) => ({ ...c, vendorName: e.target.value }))} required />
              </label>
              <label className="text-sm text-muted">
                Mobile Number
                <input className="ui-field mt-1 w-full" value={form.mobileNumber} onChange={(e) => setForm((c) => ({ ...c, mobileNumber: e.target.value }))} placeholder="10-digit mobile" inputMode="numeric" required />
              </label>
              <label className="text-sm text-muted">
                Email
                <input type="email" className="ui-field mt-1 w-full" value={form.email} onChange={(e) => setForm((c) => ({ ...c, email: e.target.value }))} required />
              </label>
              <label className="text-sm text-muted">
                Preferred Activity
                <input className="ui-field mt-1 w-full" value={form.preferredActivity} onChange={(e) => setForm((c) => ({ ...c, preferredActivity: e.target.value }))} required />
              </label>
              <label className="text-sm text-muted">
                Price Inclusive GST
                <input type="number" min="0" step="0.01" className="ui-field mt-1 w-full" value={form.priceInclusiveGst} onChange={(e) => setForm((c) => ({ ...c, priceInclusiveGst: e.target.value }))} required />
              </label>
              <label className="text-sm text-muted">
                Revenue Share (%)
                <input type="number" min="0" max="100" step="0.01" className="ui-field mt-1 w-full" value={form.revenueShare} onChange={(e) => setForm((c) => ({ ...c, revenueShare: e.target.value }))} required />
              </label>
              <label className="text-sm text-muted md:col-span-2">
                Address
                <textarea className="ui-field mt-1 min-h-24 w-full" value={form.address} onChange={(e) => setForm((c) => ({ ...c, address: e.target.value }))} required />
              </label>
              <label className="text-sm text-muted">
                Bank Account Number
                <input className="ui-field mt-1 w-full" value={form.bankAccountNumber} onChange={(e) => setForm((c) => ({ ...c, bankAccountNumber: e.target.value }))} inputMode="numeric" required />
              </label>
              <label className="text-sm text-muted">
                Bank Name
                <input className="ui-field mt-1 w-full" value={form.bankName} onChange={(e) => setForm((c) => ({ ...c, bankName: e.target.value }))} required />
              </label>
              <label className="text-sm text-muted">
                IFSC Code
                <input className="ui-field mt-1 w-full uppercase" value={form.ifscCode} onChange={(e) => setForm((c) => ({ ...c, ifscCode: e.target.value.toUpperCase() }))} required />
              </label>
              <label className="text-sm text-muted">
                Branch
                <input className="ui-field mt-1 w-full" value={form.branch} onChange={(e) => setForm((c) => ({ ...c, branch: e.target.value }))} required />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
              <p className="text-xs text-muted">All fields are required. Please verify banking and revenue details before submit.</p>
              <button type="submit" className="ui-btn ui-btn-primary min-h-10 px-5" disabled={saving}>
                {saving ? "Submitting..." : "Submit Vendor Details"}
              </button>
            </div>
          </form>
        )}
      </DetailPanel>
    </ModulePageLayout>
  );
};

export default ThirdPartyDashboard;
