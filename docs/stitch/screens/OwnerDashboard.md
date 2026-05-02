# OwnerDashboard

## Component Map
1. `AppShell`
2. KPI row: Total Leads, Active Shifts, Revenue Today, Active Sessions
3. Primary actions: Governance Review, Create Workspace, Audit Sweep
4. Activity stream panel
5. Alerts and recovery panel

## State Matrix
| State | Behavior |
|---|---|
| Loading | KPI skeletons and feed placeholders |
| Ready | Full metric and feed rendering |
| Empty | Empty-state panel in activity/alerts |
| Error | Critical banner with retry guidance |

