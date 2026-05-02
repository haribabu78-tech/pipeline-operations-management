# AdminDashboard

## Component Map
1. `AppShell`
2. KPI row: Pending Leads, Shift Compliance, Refund Requests, Overdue Tasks
3. Primary actions: Create User, Lead Rebalance, Approve Refund
4. Activity stream panel
5. Alerts and recovery panel

## State Matrix
| State | Behavior |
|---|---|
| Loading | Dashboard skeleton cards |
| Ready | Data-driven cards and operational alerts |
| Empty | Empty-state cards for missing feed data |
| Error | Error banner with degraded indicator |

