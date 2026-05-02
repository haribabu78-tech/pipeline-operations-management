# TelecallerDashboard

## Component Map
1. `AppShell`
2. KPI row: Pending Pool, Assigned Leads, Callbacks Due, Conversion Today
3. Primary actions: Claim Lead, Submit Feedback, Shift Control
4. Activity stream panel
5. Alerts and recovery panel

## State Matrix
| State | Behavior |
|---|---|
| Loading | Placeholder KPI and feed blocks |
| Ready | Action-first telecaller board |
| Empty | Empty-state guidance for no items |
| Error | Error banner with muted stream fallback |

