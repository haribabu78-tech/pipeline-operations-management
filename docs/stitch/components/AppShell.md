# AppShell

## Purpose
Responsive, role-aware dashboard frame that hosts sidebar, topbar, and content sections.

## Inputs
- `role`, `roleTitle`, `subtitle`
- user metadata (`userName`, `userEmail`, `mustChangePassword`)
- `navItems`, `primaryActions`, `quickFabAction`
- `themeMode`, `onCycleTheme`, `onLogout`
- `workspaceCount`

## Composition
1. `Sidebar`
2. `Topbar`
3. Main content container
4. Mobile bottom action bar
5. Mobile FAB

## States
- Default
- Reduced-motion
- Mobile compact
- Password-warning present

