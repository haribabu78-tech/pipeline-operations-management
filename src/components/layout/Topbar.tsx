import { ThemeMode } from "../../api/types";

interface TopbarProps {
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  onLogout: () => void;
  onOpenMobileNav?: () => void;
  showMobileNavToggle?: boolean;
  mobileNavOpen?: boolean;
  mobileNavDrawerId?: string;
}

const themeModeLabel: Record<ThemeMode, string> = {
  light: "Light",
  dark: "Dark",
  system: "System"
};

export const Topbar = ({
  themeMode,
  onCycleTheme,
  onLogout,
  onOpenMobileNav,
  showMobileNavToggle = false,
  mobileNavOpen = false,
  mobileNavDrawerId
}: TopbarProps) => {
  return (
    <header className="relative isolate overflow-hidden rounded-2xl-soft border border-border/70 bg-panel px-4 py-3 shadow-panel lg:hidden">
      <div className="flex items-center justify-between gap-3">
        <div className="flex shrink-0 items-center gap-2">
          {showMobileNavToggle ? (
            <button
              type="button"
              onClick={onOpenMobileNav}
              aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileNavOpen}
              aria-controls={mobileNavDrawerId}
              className="ui-btn ui-btn-neutral gap-2 px-3 text-xs lg:hidden"
            >
              <span className="inline-flex w-4 flex-col gap-1" aria-hidden="true">
                <span className="h-0.5 w-full rounded bg-current" />
                <span className="h-0.5 w-full rounded bg-current" />
                <span className="h-0.5 w-full rounded bg-current" />
              </span>
              Menu
            </button>
          ) : (
            <span />
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCycleTheme}
            aria-label="Cycle theme mode"
            className="ui-btn ui-btn-neutral text-xs"
          >
            Theme: {themeModeLabel[themeMode]}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="ui-btn ui-btn-danger text-xs focus-visible:ring-critical/50"
          >
            Logout
          </button>
        </div>
      </div>
    </header>
  );
};
