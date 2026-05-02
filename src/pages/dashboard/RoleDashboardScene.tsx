import { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { DashboardWidgetState, ModuleTab, Role } from "../../api/types";
import { AppShell } from "../../components/layout/AppShell";
import { ActionCard } from "../../components/ui/ActionCard";
import { EmptyState } from "../../components/ui/EmptyState";
import { KpiCard } from "../../components/ui/KpiCard";
import { Skeleton } from "../../components/ui/Skeleton";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { useAuth } from "../../features/auth/auth-context";
import { DashboardFeedItem, DashboardSnapshot, loadDashboardData } from "../../features/dashboard/dashboard-data";
import { getRoleConfig, rolePathMap } from "../../features/dashboard/role-config";
import {
  getRoleMobileShortcuts,
  isPathAllowedForRole,
  resolveRoleActionRoute
} from "../../features/navigation/action-route-map";
import { getTabForPath, getTabsForRole } from "../../features/navigation/module-manifest";
import { useTheme } from "../../features/theme/theme-context";

const toneStyle = (tone: DashboardFeedItem["tone"]): DashboardFeedItem["tone"] => tone;

export const RoleDashboardScene = ({ role }: { role: Role }) => {
  const { session, logout } = useAuth();
  const { mode, cycleMode } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [state, setState] = useState<DashboardWidgetState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);

  const config = getRoleConfig(role);

  useEffect(() => {
    if (!session || session.user.role !== role) {
      return;
    }

    let cancelled = false;

    // Stale-while-revalidate: show cached data instantly, then refresh in background.
    const cacheKey = `pipeline:dashboard-cache:${role}`;
    const CACHE_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const cached = JSON.parse(raw) as { data: DashboardSnapshot; cachedAt: number };
        if (Date.now() - cached.cachedAt < CACHE_MAX_AGE_MS) {
          setSnapshot(cached.data);
          setState(cached.data.activity.length === 0 ? "empty" : "ready");
        }
      }
    } catch {
      // Ignore corrupt cache
    }

    const run = async () => {
      // Only show loading skeleton if we have no cached data to show
      if (!snapshot) {
        setState("loading");
      }
      setError(null);
      try {
        const nextSnapshot = await loadDashboardData({
          role,
          token: session.token,
          userId: session.user.id
        });
        if (cancelled) {
          return;
        }
        setSnapshot(nextSnapshot);
        setState(nextSnapshot.activity.length === 0 ? "empty" : "ready");
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ data: nextSnapshot, cachedAt: Date.now() }));
        } catch {
          // localStorage full or unavailable — ignore
        }
      } catch (err) {
        if (cancelled) {
          return;
        }
        // Only show error state if we have no stale data to show
        if (!snapshot) {
          setError(err instanceof Error ? err.message : "Failed to load dashboard");
          setState("error");
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, session]);

  if (!session) {
    return <Navigate replace to="/login" />;
  }
  if (session.user.role !== role) {
    return <Navigate replace to={rolePathMap[session.user.role]} />;
  }

  const deniedModule = (location.state as { deniedModule?: ModuleTab } | undefined)?.deniedModule;
  const moduleNav = getTabsForRole(role).map((tab) => ({ label: tab.label, href: tab.path }));
  const mobileShortcuts = getRoleMobileShortcuts(role);
  const quickFabHref = resolveRoleActionRoute(role, config.quickFabAction.id);

  const kpiCards = config.kpis.map((kpi) => ({
    ...kpi,
    value: snapshot?.kpiValues[kpi.id] ?? "-"
  }));

  const routeAction = (targetPath: string) => {
    if (isPathAllowedForRole(role, targetPath)) {
      navigate(targetPath);
      return;
    }

    navigate(rolePathMap[role], {
      state: { deniedModule: getTabForPath(targetPath) }
    });
  };

  return (
    <AppShell
      role={role}
      userName={session.user.name}
      navItems={moduleNav}
      primaryActions={config.primaryActions}
      quickFabAction={config.quickFabAction}
      quickFabHref={quickFabHref}
      mobileShortcuts={mobileShortcuts}
      themeMode={mode}
      onCycleTheme={cycleMode}
      onLogout={() => void logout()}
    >
      <div className="ui-section-stack lg:space-y-5">
        {deniedModule ? (
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-warning" aria-live="polite">
            Access to <span className="font-semibold">{deniedModule}</span> is not permitted for your role.
          </div>
        ) : null}

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {state === "loading"
            ? config.kpis.map((kpi) => <Skeleton className="h-32 rounded-xl" key={kpi.id} />)
            : kpiCards.map((kpi) => <KpiCard key={kpi.id} label={kpi.label} value={kpi.value} tone={kpi.tone} />)}
        </section>

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {config.primaryActions.map((action) => (
            // Action cards are route-driven shortcuts in MVP navigation shell.
            <ActionCard
              key={action.id}
              label={action.label}
              description={action.description}
              hotkey={action.hotkey}
              tone={action.tone ?? "info"}
              to={resolveRoleActionRoute(role, action.id)}
              onClick={() => routeAction(resolveRoleActionRoute(role, action.id))}
            />
          ))}
        </section>

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <article className="ui-panel min-h-[22rem] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl tracking-tight text-text lg:text-2xl">Activity Stream</h2>
              <StatusBadge tone="info">Live</StatusBadge>
            </div>
            <div className="mt-3 space-y-3">
              {state === "loading" ? (
                <>
                  <Skeleton className="h-12 rounded-xl" />
                  <Skeleton className="h-12 rounded-xl" />
                </>
              ) : snapshot?.activity.length ? (
                snapshot.activity.map((item) => (
                  <div key={item.id} className="relative rounded-xl border border-border/45 bg-panel px-3 py-2.5 shadow-sm">
                    <StatusBadge tone={toneStyle(item.tone)} className="absolute right-3 top-2.5" />
                    <div className="pr-24">
                      <p className="text-sm font-semibold text-text">{item.title}</p>
                    </div>
                    <p className="mt-1 text-xs text-muted">{item.detail}</p>
                  </div>
                ))
              ) : (
                <EmptyState title="No events" description="Activity will appear once events are generated." />
              )}
            </div>
          </article>

          <article className="ui-panel min-h-[22rem] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl tracking-tight text-text lg:text-2xl">Alerts & Recovery</h2>
              <StatusBadge tone={state === "error" ? "critical" : "success"}>
                {state === "error" ? "Attention" : "Stable"}
              </StatusBadge>
            </div>
            <div className="mt-3 space-y-3" aria-live="polite">
              {state === "error" ? (
                <div className="rounded-xl border border-critical/40 bg-critical/10 p-3 text-sm text-critical">
                  {error ?? "Dashboard data unavailable."}
                </div>
              ) : snapshot?.alerts.length ? (
                snapshot.alerts.map((item) => (
                  <div key={item.id} className="relative rounded-xl border border-border/45 bg-panel px-3 py-2.5 shadow-sm">
                    <StatusBadge tone={toneStyle(item.tone)} className="absolute right-3 top-2.5" />
                    <div className="pr-24">
                      <p className="text-sm font-semibold text-text">{item.title}</p>
                    </div>
                    <p className="mt-1 text-xs text-muted">{item.detail}</p>
                  </div>
                ))
              ) : (
                <EmptyState title="No alerts" description="No actionable alerts right now." />
              )}
            </div>
          </article>
        </section>
      </div>
    </AppShell>
  );
};
