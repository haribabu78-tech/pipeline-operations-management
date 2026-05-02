import { ReactNode } from "react";
import { NavLink, Navigate, useLocation } from "react-router-dom";
import { ModuleTab } from "../../api/types";
import { useAuth } from "../../features/auth/auth-context";
import { getRoleConfig, rolePathMap } from "../../features/dashboard/role-config";
import { getRoleMobileShortcuts, resolveRoleActionRoute } from "../../features/navigation/action-route-map";
import { canRoleAccessTab, getTabsForRole } from "../../features/navigation/module-manifest";
import { useTheme } from "../../features/theme/theme-context";
import { AppShell } from "./AppShell";

interface ModulePageLayoutProps {
  moduleTab: ModuleTab;
  title: string;
  subtitle: string;
  breadcrumbs: string[];
  subnav?: Array<{ label: string; to: string }>;
  subnavActions?: ReactNode;
  children: ReactNode;
  hideHeader?: boolean;
}

export const ModulePageLayout = ({
  moduleTab,
  title,
  subtitle,
  breadcrumbs,
  subnav = [],
  subnavActions,
  children,
  hideHeader = false
}: ModulePageLayoutProps) => {
  const { session, logout } = useAuth();
  const { mode, cycleMode } = useTheme();
  const location = useLocation();

  if (!session) {
    return <Navigate replace to="/login" />;
  }

  if (!canRoleAccessTab(session.user.role, moduleTab)) {
    return <Navigate replace to={rolePathMap[session.user.role]} state={{ deniedModule: moduleTab }} />;
  }

  const roleConfig = getRoleConfig(session.user.role);
  const tabNav = getTabsForRole(session.user.role).map((tab) => ({
    label: tab.label,
    href: tab.path
  }));
  const mobileShortcuts = getRoleMobileShortcuts(session.user.role);
  const quickFabHref = resolveRoleActionRoute(session.user.role, roleConfig.quickFabAction.id);

  return (
    <AppShell
      role={session.user.role}
      userName={session.user.name}
      navItems={tabNav}
      primaryActions={roleConfig.primaryActions}
      quickFabAction={roleConfig.quickFabAction}
      quickFabHref={quickFabHref}
      mobileShortcuts={mobileShortcuts}
      themeMode={mode}
      onCycleTheme={cycleMode}
      onLogout={() => void logout()}
    >
      <div className="ui-section-stack lg:space-y-5">
        {!hideHeader && (
          <div className="ui-toolbar">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-muted">
              {breadcrumbs.map((crumb, index) => (
                <span key={`${crumb}-${index}`} className="inline-flex items-center gap-1">
                  {index > 0 ? <span>/</span> : null}
                  <span>{crumb}</span>
                </span>
              ))}
            </nav>
            <h2 className="mt-2 font-display text-3xl leading-none tracking-tight text-text lg:text-[2rem]">{title}</h2>
            <p className="mt-1 text-sm text-muted">{subtitle}</p>
          </div>
        )}

        {!hideHeader && (subnav.length > 0 || subnavActions) ? (
          <div className="flex flex-wrap items-center gap-2">
            {subnav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `ui-btn min-h-9 px-3 py-1.5 text-xs ${
                    isActive || location.pathname === item.to ? "ui-btn-info" : "ui-btn-neutral"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            {subnavActions}
          </div>
        ) : null}

        <div className={hideHeader ? "" : "ui-section-stack lg:space-y-5"}>{children}</div>
      </div>
    </AppShell>
  );
};
