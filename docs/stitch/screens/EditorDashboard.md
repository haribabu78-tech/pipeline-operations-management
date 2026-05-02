# EditorDashboard

## Component Map
1. `AppShell`
2. KPI row: Assigned Tasks, Due Today, Blocked Tasks, Storage Usage
3. Primary actions: Upload Asset, Update Task, Mark Review Ready
4. Activity stream panel
5. Alerts and recovery panel

## State Matrix
| State | Behavior |
|---|---|
| Loading | Skeleton metric cards |
| Ready | Task and media-centric control panel |
| Empty | Empty-state hints for idle workload |
| Error | Error banner and stable layout fallback |

