import { FormEvent, useEffect, useMemo, useState } from "react";
import { authApi } from "../../api/auth";
import { ThemeMode, UserGender, UserNotificationSettings, UserProfileBundle, VendorRegistrationRecord } from "../../api/types";
import { userProfilesApi } from "../../api/user-profiles";
import { vendorRegistrationApi } from "../../api/vendor-registration";
import { usersApi } from "../../api/users";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { DetailPanel } from "../../components/ui/DetailPanel";
import { SummaryCards } from "../../components/ui/SummaryCards";
import { useAuth } from "../../features/auth/auth-context";
import { getTabsForRole } from "../../features/navigation/module-manifest";
import {
  createDefaultUserPreferences,
  loadUserPreferences,
  saveUserPreferences,
  type NotificationSound,
  type UserPreferenceState
} from "../../features/preferences/user-preferences";
import { useTheme } from "../../features/theme/theme-context";

export type SettingsView = "profile" | "password" | "preferences";

const subnav = [
  { label: "Profile", to: "/settings/profile" },
  { label: "Password", to: "/settings/password" },
  { label: "Preferences", to: "/settings/preferences" }
];

const titleMap: Record<SettingsView, string> = {
  profile: "Profile Settings",
  password: "Password Security",
  preferences: "Display Preferences"
};

const subtitleMap: Record<SettingsView, string> = {
  profile: "Account identity and workspace visibility details.",
  password: "Rotate credentials and enforce secure access habits.",
  preferences: "Theme, navigation defaults, and local notification behavior."
};

const supportsBrowserNotifications = typeof window !== "undefined" && "Notification" in window;
const MAX_CUSTOM_SOUND_BYTES = 300 * 1024;
const MAX_PROFILE_PHOTO_BYTES = 350 * 1024;

interface ProfileFormState {
  name: string;
  email: string;
  phone: string;
  profilePhotoUrl: string;
  dob: string;
  gender: "" | UserGender;
  branchId: string;
  aadharNumber: string;
  panNumber: string;
  bankAccountNumber: string;
  bankName: string;
  ifscCode: string;
}

const createEmptyProfileForm = (): ProfileFormState => ({
  name: "",
  email: "",
  phone: "",
  profilePhotoUrl: "",
  dob: "",
  gender: "",
  branchId: "",
  aadharNumber: "",
  panNumber: "",
  bankAccountNumber: "",
  bankName: "",
  ifscCode: ""
});

const toProfileForm = (bundle: UserProfileBundle): ProfileFormState => ({
  name: bundle.account.name ?? "",
  email: bundle.account.email ?? "",
  phone: bundle.account.phone ?? "",
  profilePhotoUrl: bundle.profile.profilePhotoUrl ?? "",
  dob: bundle.profile.dob ?? "",
  gender: bundle.profile.gender ?? "",
  branchId: bundle.profile.branchId ?? "",
  aadharNumber: bundle.sensitive.aadharNumber ?? "",
  panNumber: bundle.sensitive.panNumber ?? "",
  bankAccountNumber: bundle.sensitive.bankAccountNumber ?? "",
  bankName: bundle.sensitive.bankName ?? "",
  ifscCode: bundle.sensitive.ifscCode ?? ""
});

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) {
        reject(new Error("Failed to read file."));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsDataURL(file);
  });

const SettingsModule = ({ view }: { view: SettingsView }) => {
  const { session, updateSessionUser } = useAuth();
  const { mode, setMode } = useTheme();
  const [loading, setLoading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [currentTheme, setCurrentTheme] = useState<ThemeMode>(mode);
  const [preferences, setPreferences] = useState<UserPreferenceState>(createDefaultUserPreferences("/dashboard"));
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission>(
    supportsBrowserNotifications ? Notification.permission : "denied"
  );
  const [profileBundle, setProfileBundle] = useState<UserProfileBundle | null>(null);
  const [profileForm, setProfileForm] = useState<ProfileFormState>(createEmptyProfileForm());
  const [vendorRegistration, setVendorRegistration] = useState<VendorRegistrationRecord | null>(null);

  const availableTabs = useMemo(() => {
    if (!session) {
      return [];
    }
    return getTabsForRole(session.user.role);
  }, [session]);

  useEffect(() => {
    if (!session) {
      return;
    }
    const defaultTabPath = availableTabs[0]?.path ?? "/dashboard";
    const stored = loadUserPreferences(session.user.id, defaultTabPath);
    setPreferences({
      ...stored,
      notifications: session.user.notificationSettings ?? stored.notifications
    });
    setCurrentTheme(mode);
  }, [session, availableTabs, mode]);

  useEffect(() => {
    setBrowserPermission(supportsBrowserNotifications ? Notification.permission : "denied");
  }, []);

  useEffect(() => {
    if (!session || view !== "profile" || session.user.role === "ThirdParty" || !userProfilesApi.isActive()) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void userProfilesApi
      .get(session.token, session.user.id)
      .then((bundle) => {
        if (cancelled) {
          return;
        }
        setProfileBundle(bundle);
        setProfileForm(toProfileForm(bundle));
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "Failed to load profile.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [session, view]);

  useEffect(() => {
    if (!session || session.user.role !== "ThirdParty" || view !== "profile") {
      return;
    }
    let cancelled = false;
    setLoading(true);
    void vendorRegistrationApi
      .getMine(session.token)
      .then((record) => { if (!cancelled) setVendorRegistration(record); })
      .catch(() => { if (!cancelled) setVendorRegistration(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [session, view]);

  const clearStatus = () => {
    setError(null);
    setSuccess(null);
  };

  const onUpdatePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session) return;
    const form = event.currentTarget;

    const formData = new FormData(form);
    const oldPassword = String(formData.get("oldPassword") ?? "");
    const newPassword = String(formData.get("newPassword") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");

    clearStatus();
    if (newPassword !== confirmPassword) {
      setError("New password and confirm password must match.");
      return;
    }

    setLoading(true);
    try {
      await authApi.resetPassword(session.token, oldPassword, newPassword);
      setSuccess("Password updated successfully.");
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update password.");
    } finally {
      setLoading(false);
    }
  };

  const onSavePreferences = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session) return;

    clearStatus();
    const normalizedNotificationSettings: UserNotificationSettings = {
      sound: preferences.notifications.sound,
      browserPushEnabled: preferences.notifications.browserPushEnabled,
      customSoundDataUrl:
        preferences.notifications.sound === "custom" ? preferences.notifications.customSoundDataUrl : undefined
    };

    try {
      setMode(currentTheme);
      await usersApi.update(session.token, session.user.id, {
        notificationSettings: normalizedNotificationSettings
      });
      updateSessionUser({
        notificationSettings: normalizedNotificationSettings
      });
      saveUserPreferences(session.user.id, {
        ...preferences,
        notifications: normalizedNotificationSettings
      });
      setSuccess("Preferences saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save preferences.");
    }
  };

  const onRequestBrowserNotifications = async () => {
    if (!supportsBrowserNotifications) {
      setError("Browser notifications are not supported in this browser.");
      return;
    }
    clearStatus();
    try {
      const permission = await Notification.requestPermission();
      setBrowserPermission(permission);
      if (permission === "granted") {
        setPreferences((current) => ({
          ...current,
          notifications: {
            ...current.notifications,
            browserPushEnabled: true
          }
        }));
        setSuccess("Browser notifications enabled.");
      } else if (permission === "denied") {
        setPreferences((current) => ({
          ...current,
          notifications: {
            ...current.notifications,
            browserPushEnabled: false
          }
        }));
        setError("Browser notifications were blocked. You can enable them from browser site settings.");
      } else {
        setSuccess("Notification permission request dismissed.");
      }
    } catch {
      setError("Failed to request browser notification permission.");
    }
  };

  const onUploadCustomSound = (file: File | null) => {
    if (!file) {
      return;
    }
    if (!file.type.startsWith("audio/")) {
      setError("Please select a valid audio file.");
      return;
    }
    if (file.size > MAX_CUSTOM_SOUND_BYTES) {
      setError("Custom sound is too large. Please upload an audio file under 300 KB.");
      return;
    }
    clearStatus();
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) {
        setError("Failed to read audio file.");
        return;
      }
      setPreferences((current) => ({
        ...current,
        notifications: {
          ...current.notifications,
          sound: "custom",
          customSoundDataUrl: result
        }
      }));
      setSuccess("Custom notification sound selected.");
    };
    reader.onerror = () => {
      setError("Failed to read audio file.");
    };
    reader.readAsDataURL(file);
  };

  const updateProfileField = <Key extends keyof ProfileFormState>(key: Key, value: ProfileFormState[Key]) => {
    setProfileForm((current) => ({ ...current, [key]: value }));
  };

  const onUploadProfilePhoto = async (file: File | null) => {
    if (!file) {
      return;
    }
    clearStatus();
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file for the display picture.");
      return;
    }
    if (file.size > MAX_PROFILE_PHOTO_BYTES) {
      setError("Profile photo is too large. Please upload an image under 350 KB.");
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      updateProfileField("profilePhotoUrl", dataUrl);
      setSuccess("Display picture is ready to save.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to read profile photo.");
    }
  };

  const onSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || !profileBundle) return;

    clearStatus();
    setSavingProfile(true);
    try {
      let nextAccount = profileBundle.account;
      const accountChanged =
        profileForm.name.trim() !== (profileBundle.account.name ?? "") ||
        profileForm.email.trim() !== (profileBundle.account.email ?? "") ||
        profileForm.phone.trim() !== (profileBundle.account.phone ?? "");

      if (accountChanged) {
        const result = await usersApi.update(session.token, session.user.id, {
          name: profileForm.name.trim(),
          email: profileForm.email.trim(),
          phone: profileForm.phone.trim()
        });
        nextAccount = result.user;
        updateSessionUser({
          name: result.user.name,
          email: result.user.email,
          phone: result.user.phone
        });
      }

      const updatedBundle = await userProfilesApi.update(session.token, session.user.id, {
        profilePhotoUrl: profileForm.profilePhotoUrl.trim() || undefined,
        dob: profileForm.dob || undefined,
        gender: profileForm.gender || undefined,
        branchId: profileForm.branchId.trim() || undefined,
        aadharNumber: profileForm.aadharNumber.trim() || undefined,
        panNumber: profileForm.panNumber.trim() || undefined,
        bankAccountNumber: profileForm.bankAccountNumber.trim() || undefined,
        bankName: profileForm.bankName.trim() || undefined,
        ifscCode: profileForm.ifscCode.trim() || undefined
      });

      const mergedBundle: UserProfileBundle = {
        ...updatedBundle,
        account: nextAccount
      };
      setProfileBundle(mergedBundle);
      setProfileForm(toProfileForm(mergedBundle));
      setSuccess("Profile updated.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  if (!session) {
    return null;
  }

  return (
    <ModulePageLayout
      moduleTab="Settings"
      title={titleMap[view]}
      subtitle={subtitleMap[view]}
      breadcrumbs={["Pipeline", "Settings", titleMap[view]]}
      subnav={subnav}
    >
      {error ? (
        <p className="mb-3 rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical" aria-live="polite">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="mb-3 rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-sm text-success" aria-live="polite">
          {success}
        </p>
      ) : null}

      {view === "profile" && session.user.role === "ThirdParty" ? (
        <div className="space-y-4">
          <SummaryCards
            items={[
              { id: "role", label: "Role", value: "Third Party Partner", tone: "info" },
              {
                id: "password-state",
                label: "Password State",
                value: session.user.mustChangePassword ? "Must Change" : "Compliant",
                tone: session.user.mustChangePassword ? "warning" : "success"
              },
              { id: "account-status", label: "Account Status", value: "Active", tone: "success" },
              { id: "access", label: "Access Level", value: "Partner Portal", tone: "muted" }
            ]}
          />

          <DetailPanel title="Account Information">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {[
                { label: "Name", value: session.user.name },
                { label: "Email", value: session.user.email ?? "—" },
                { label: "Role", value: "Third Party Partner" }
              ].map(({ label, value }) => (
                <div key={label} className="rounded-xl border border-border/60 bg-surface/35 p-3">
                  <p className="text-xs uppercase tracking-[0.08em] text-muted">{label}</p>
                  <p className="mt-1 text-sm font-medium text-text break-words">{value}</p>
                </div>
              ))}
            </div>
          </DetailPanel>

          <DetailPanel title="Vendor Registration Details">
            {loading ? (
              <p className="text-sm text-muted">Loading vendor profile...</p>
            ) : vendorRegistration ? (
              <>
                <p className="mb-3 rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
                  These details were submitted during vendor registration. Contact Owner/Admin for any updates.
                </p>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {[
                    { label: "Vendor Name", value: vendorRegistration.vendorName },
                    { label: "Company Name", value: vendorRegistration.companyName },
                    { label: "Branch", value: vendorRegistration.branchId === "0" ? "Vizag" : vendorRegistration.branchId === "1" ? "Kakinada" : vendorRegistration.branchId === "2" ? "Rajahmundry" : vendorRegistration.branchId },
                    { label: "Mobile Number", value: vendorRegistration.mobileNumber },
                    { label: "Email", value: vendorRegistration.email },
                    { label: "GST Number", value: vendorRegistration.gstNumber || "—" },
                    { label: "Address", value: vendorRegistration.address },
                    { label: "Bank Account Number", value: vendorRegistration.bankAccountNumber },
                    { label: "Bank Name", value: vendorRegistration.bankName },
                    { label: "IFSC Code", value: vendorRegistration.ifscCode },
                    { label: "Bank Branch", value: vendorRegistration.bankBranch },
                    { label: "Approved On", value: vendorRegistration.reviewedAt ? new Date(vendorRegistration.reviewedAt).toLocaleDateString() : "—" }
                  ].map(({ label, value }) => (
                    <div key={label} className="rounded-xl border border-border/60 bg-surface/35 p-3">
                      <p className="text-xs uppercase tracking-[0.08em] text-muted">{label}</p>
                      <p className="mt-1 text-sm font-medium text-text break-words">{value}</p>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted">No vendor registration details found. Please contact Owner/Admin.</p>
            )}
          </DetailPanel>
        </div>
      ) : null}

      {view === "profile" && session.user.role !== "ThirdParty" ? (
        <>
          <SummaryCards
            items={[
              {
                id: "completion",
                label: "Profile Completion",
                value: `${profileBundle?.profile.profileCompletionPercent ?? 0}%`,
                tone: "success"
              },
              { id: "role", label: "Role", value: session.user.role, tone: "info" },
              {
                id: "password-state",
                label: "Password State",
                value: session.user.mustChangePassword ? "Must Change" : "Compliant",
                tone: session.user.mustChangePassword ? "warning" : "success"
              },
              { id: "security", label: "Security Model", value: "Masked Only", tone: "warning" }
            ]}
          />

          <form className="mt-4 space-y-4" onSubmit={onSaveProfile}>
            <DetailPanel title="Profile Completion">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[0.9fr,1.1fr]">
                <div className="rounded-2xl border border-border bg-panel/50 p-4">
                  <div className="flex items-center gap-4">
                    <div className="flex size-24 items-center justify-center overflow-hidden rounded-2xl border border-border bg-surface">
                      {profileForm.profilePhotoUrl ? (
                        <img src={profileForm.profilePhotoUrl} alt="Profile preview" className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-2xl font-semibold text-muted">{session.user.name.slice(0, 1).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-text">Display Picture</p>
                      <label className="inline-flex cursor-pointer items-center rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-text">
                        Upload DP
                        <input type="file" accept="image/*" className="hidden" onChange={(event) => void onUploadProfilePhoto(event.target.files?.[0] ?? null)} />
                      </label>
                      <p className="text-xs text-muted">Stored directly in the profile document for now. Keep the image compact.</p>
                    </div>
                  </div>

                  <div className="mt-4 rounded-2xl border border-accent/25 bg-accent/10 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-text">Completion Progress</p>
                      <p className="text-sm font-semibold text-accent">{profileBundle?.profile.profileCompletionPercent ?? 0}%</p>
                    </div>
                    <div className="mt-3 h-3 overflow-hidden rounded-full bg-surface">
                      <div
                        className="h-full rounded-full bg-accent transition-[width]"
                        style={{ width: `${Math.max(0, Math.min(100, profileBundle?.profile.profileCompletionPercent ?? 0))}%` }}
                      />
                    </div>
                    <p className="mt-3 text-xs text-muted">
                      Completion checks photo, name, email, phone, DOB, gender, Aadhaar, PAN, bank name, account number, and IFSC.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-warning/35 bg-warning/10 p-4">
                  <p className="text-sm font-semibold text-text">Security Notice</p>
                  <p className="mt-2 text-sm text-muted">
                    {profileBundle?.profile.securityNotice ??
                      "Sensitive profile data is masked in the app UI, but the current authentication/session model is not a secure KYC-grade backend yet."}
                  </p>
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-border bg-surface px-3 py-3">
                      <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Aadhaar</p>
                      <p className="mt-1 text-sm font-semibold text-text">{profileBundle?.maskedSensitive.aadharNumber ?? "-"}</p>
                    </div>
                    <div className="rounded-xl border border-border bg-surface px-3 py-3">
                      <p className="text-[11px] uppercase tracking-[0.08em] text-muted">PAN</p>
                      <p className="mt-1 text-sm font-semibold text-text">{profileBundle?.maskedSensitive.panNumber ?? "-"}</p>
                    </div>
                    <div className="rounded-xl border border-border bg-surface px-3 py-3">
                      <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Bank Account</p>
                      <p className="mt-1 text-sm font-semibold text-text">{profileBundle?.maskedSensitive.bankAccountNumber ?? "-"}</p>
                    </div>
                  </div>
                </div>
              </div>
            </DetailPanel>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <DetailPanel title="Personal Details">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Full Name
                    <input className="ui-field min-h-10" value={profileForm.name} onChange={(event) => updateProfileField("name", event.target.value)} required />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Email
                    <input className="ui-field min-h-10" type="email" value={profileForm.email} onChange={(event) => updateProfileField("email", event.target.value)} required />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Mobile Number
                    <input className="ui-field min-h-10" value={profileForm.phone} onChange={(event) => updateProfileField("phone", event.target.value)} placeholder="10-digit phone" />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Date Of Birth
                    <input className="ui-field min-h-10" type="date" value={profileForm.dob} onChange={(event) => updateProfileField("dob", event.target.value)} />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Gender
                    <select className="ui-field min-h-10" value={profileForm.gender} onChange={(event) => updateProfileField("gender", event.target.value as "" | UserGender)}>
                      <option value="">Select gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Branch
                    <select className="ui-field min-h-10" value={profileForm.branchId} onChange={(event) => updateProfileField("branchId", event.target.value)}>
                      <option value="">Select branch</option>
                      <option value="0">Visakhapatnam</option>
                      <option value="1">Kakinada</option>
                      <option value="2">Rajahmundry</option>
                    </select>
                  </label>
                </div>
              </DetailPanel>

              <DetailPanel title="KYC And Bank Details">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Aadhaar Number
                    <input className="ui-field min-h-10" value={profileForm.aadharNumber} onChange={(event) => updateProfileField("aadharNumber", event.target.value)} />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    PAN Number
                    <input className="ui-field min-h-10" value={profileForm.panNumber} onChange={(event) => updateProfileField("panNumber", event.target.value.toUpperCase())} />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Bank Name
                    <input className="ui-field min-h-10" value={profileForm.bankName} onChange={(event) => updateProfileField("bankName", event.target.value)} />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                    Account Number
                    <input className="ui-field min-h-10" value={profileForm.bankAccountNumber} onChange={(event) => updateProfileField("bankAccountNumber", event.target.value)} />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted md:col-span-2">
                    IFSC Code
                    <input className="ui-field min-h-10" value={profileForm.ifscCode} onChange={(event) => updateProfileField("ifscCode", event.target.value.toUpperCase())} />
                  </label>
                </div>
              </DetailPanel>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={savingProfile || loading}
                className="rounded-lg border border-accent/45 bg-accent/10 px-4 py-2 text-sm font-semibold text-accent disabled:opacity-70"
              >
                {savingProfile ? "Saving..." : "Save Profile"}
              </button>
              <button
                type="button"
                className="rounded-lg border border-border bg-panel px-4 py-2 text-sm font-semibold text-text"
                onClick={() => {
                  if (profileBundle) {
                    setProfileForm(toProfileForm(profileBundle));
                  }
                  clearStatus();
                }}
              >
                Reset Changes
              </button>
            </div>
          </form>
        </>
      ) : null}

      {view === "password" ? (
        <DetailPanel title="Reset Password">
          <form className="grid max-w-2xl grid-cols-1 gap-3" onSubmit={onUpdatePassword}>
            <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
              Current Password
              <input
                className="rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text"
                name="oldPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
              New Password
              <input
                className="rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
              Confirm New Password
              <input
                className="rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>
            <button
              type="submit"
              disabled={loading}
              className="w-fit rounded-lg border border-accent/45 bg-accent/10 px-4 py-2 text-sm font-semibold text-accent disabled:opacity-70"
            >
              Update Password
            </button>
          </form>
        </DetailPanel>
      ) : null}

      {view === "preferences" ? (
        <DetailPanel title="UI Preferences">
          <form className="grid max-w-3xl grid-cols-1 gap-3 md:grid-cols-2" onSubmit={onSavePreferences}>
            <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
              Theme
              <select
                className="rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text"
                value={currentTheme}
                onChange={(event) => setCurrentTheme(event.target.value as ThemeMode)}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="system">System</option>
              </select>
            </label>

            <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
              Default Tab
              <select
                className="rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text"
                value={preferences.defaultTabPath}
                onChange={(event) =>
                  setPreferences((current) => ({
                    ...current,
                    defaultTabPath: event.target.value
                  }))
                }
              >
                {availableTabs.map((tab) => (
                  <option key={tab.id} value={tab.path}>
                    {tab.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text">
              <input
                type="checkbox"
                checked={preferences.compactDensity}
                onChange={(event) =>
                  setPreferences((current) => ({
                    ...current,
                    compactDensity: event.target.checked
                  }))
                }
              />
              Use compact table density
            </label>

            <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text">
              <input
                type="checkbox"
                checked={preferences.emailDigest}
                onChange={(event) =>
                  setPreferences((current) => ({
                    ...current,
                    emailDigest: event.target.checked
                  }))
                }
              />
              Enable daily activity digest
            </label>

            <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
              Notification Sound
              <select
                className="rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text"
                value={preferences.notifications.sound}
                onChange={(event) => {
                  const nextSound = event.target.value as NotificationSound;
                  setPreferences((current) => ({
                    ...current,
                    notifications: {
                      ...current.notifications,
                      sound: nextSound
                    }
                  }));
                }}
              >
                <option value="soft">Soft Ping (Default)</option>
                <option value="chime">Chime</option>
                <option value="bell">Bell</option>
                <option value="custom">Custom Upload</option>
                <option value="off">Mute</option>
              </select>
            </label>

            <div className="rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text">
              <p className="text-xs font-semibold uppercase tracking-[0.07em] text-muted">Custom Sound Upload</p>
              <input
                type="file"
                accept="audio/*"
                className="mt-2 block w-full text-xs text-text file:mr-2 file:rounded-md file:border file:border-border/80 file:bg-surface file:px-2 file:py-1 file:text-xs file:font-semibold file:text-text"
                onChange={(event) => onUploadCustomSound(event.target.files?.[0] ?? null)}
              />
              <p className="mt-1 text-xs text-muted">
                {preferences.notifications.customSoundDataUrl
                  ? "Custom sound is ready."
                  : "Upload MP3/WAV/OGG. This is stored locally on this browser."}
              </p>
            </div>

            <div className="col-span-1 rounded-lg border border-border bg-panel px-3 py-2 text-sm text-text md:col-span-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={preferences.notifications.browserPushEnabled}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setPreferences((current) => ({
                        ...current,
                        notifications: {
                          ...current.notifications,
                          browserPushEnabled: checked
                        }
                      }));
                    }}
                  />
                  Show browser notification when tab is hidden
                </label>
                <button
                  type="button"
                  onClick={() => void onRequestBrowserNotifications()}
                  className="ui-btn ui-btn-info min-h-8 px-3 py-1 text-xs"
                  disabled={!supportsBrowserNotifications}
                >
                  Enable Browser Alerts
                </button>
              </div>
              <p className="mt-1 text-xs text-muted">Browser permission: {browserPermission}</p>
            </div>

            <div className="col-span-1 flex flex-wrap gap-2 md:col-span-2">
              <button type="submit" className="rounded-lg border border-accent/45 bg-accent/10 px-4 py-2 text-sm font-semibold text-accent">
                Save Preferences
              </button>
              <button
                type="button"
                className="rounded-lg border border-border bg-panel px-4 py-2 text-sm font-semibold text-text"
                onClick={() => {
                  const defaultTabPath = availableTabs[0]?.path ?? "/dashboard";
                  setCurrentTheme("system");
                  setPreferences(createDefaultUserPreferences(defaultTabPath));
                  clearStatus();
                }}
              >
                Reset Local Defaults
              </button>
            </div>
          </form>
        </DetailPanel>
      ) : null}
    </ModulePageLayout>
  );
};

export default SettingsModule;
