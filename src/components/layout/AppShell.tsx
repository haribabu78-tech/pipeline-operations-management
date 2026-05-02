import { ReactNode, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useLocation, useNavigate } from "react-router-dom";
import { Role, ThemeMode } from "../../api/types";
import { ActionConfig } from "../../features/dashboard/role-config";
import { rolePathMap } from "../../features/dashboard/role-config";
import { isPathAllowedForRole } from "../../features/navigation/action-route-map";
import { getTabForPath } from "../../features/navigation/module-manifest";
import { MobileNavDrawer } from "./MobileNavDrawer";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

interface AppShellProps {
  role: Role;
  userName: string;
  navItems: Array<{ label: string; href: string }>;
  primaryActions: ActionConfig[];
  quickFabAction: ActionConfig;
  quickFabHref?: string;
  mobileShortcuts?: Array<{ label: string; href: string }>;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export const AppShell = ({
  role,
  userName,
  navItems,
  primaryActions,
  quickFabAction,
  quickFabHref,
  themeMode,
  onCycleTheme,
  onLogout,
  children
}: AppShellProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [navigationAnnouncement, setNavigationAnnouncement] = useState("");

  const drawerId = "mobile-navigation-drawer";

  useEffect(() => {
    setMobileNavOpen(false);
    setNavigationAnnouncement(`Navigated to ${location.pathname}`);
  }, [location.pathname]);

  const safeNavigate = (path: string | undefined) => {
    if (!path) {
      return;
    }

    if (isPathAllowedForRole(role, path)) {
      navigate(path);
      return;
    }

    navigate(rolePathMap[role], {
      state: { deniedModule: getTabForPath(path) }
    });
  };

  const animatedProps = reduceMotion
    ? {}
    : {
      initial: { opacity: 0, y: 16 },
      animate: { opacity: 1, y: 0 },
      transition: { duration: 0.26, ease: "easeOut" as const }
    };

  return (
    <div className="min-h-screen bg-base text-text">
      <div className="mx-auto flex w-full max-w-[1560px] items-start gap-0">
        <Sidebar
          role={role}
          userName={userName}
          navItems={navItems}
          themeMode={themeMode}
          onCycleTheme={onCycleTheme}
          onLogout={onLogout}
        />

        <div className="relative flex min-h-screen min-w-0 flex-1 flex-col gap-3 px-3 py-3 dark:bg-panel/14 lg:px-4 lg:py-4 xl:px-5 xl:py-5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-accent/14 to-transparent" aria-hidden="true" />
          <Topbar
            themeMode={themeMode}
            onCycleTheme={onCycleTheme}
            onLogout={onLogout}
            onOpenMobileNav={() => setMobileNavOpen((value) => !value)}
            showMobileNavToggle
            mobileNavOpen={mobileNavOpen}
            mobileNavDrawerId={drawerId}
          />

          <motion.main
            {...animatedProps}
            className="relative flex-1 px-1 py-1 lg:px-2 lg:py-1"
          >
            {children}
          </motion.main>
        </div>
      </div>

      <button
        type="button"
        onClick={() => safeNavigate(quickFabHref)}
        aria-label={quickFabAction.label}
        disabled={!quickFabHref}
        className="fixed bottom-24 right-4 z-30 inline-flex min-h-11 items-center justify-center rounded-full border border-accent/45 bg-accent px-5 py-3 text-sm font-semibold text-base shadow-panel transition-all duration-150 hover:-translate-y-0.5 hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-65 lg:hidden"
      >
        {quickFabAction.label}
      </button>

      <MobileNavDrawer
        isOpen={mobileNavOpen}
        drawerId={drawerId}
        role={role}
        userName={userName}
        navItems={navItems}
        onClose={() => setMobileNavOpen(false)}
      />

      <p className="sr-only" aria-live="polite">
        {navigationAnnouncement}
      </p>
    </div>
  );
};
