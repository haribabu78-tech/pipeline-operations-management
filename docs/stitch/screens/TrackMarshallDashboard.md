# TrackMarshallDashboard

## Component Map
1. `AppShell`
2. KPI row: Available Karts, Active Sessions, Queue Size, Open Incidents
3. Primary actions: Create Session, Update Kart, Log Incident
4. Activity stream panel
5. Alerts and recovery panel

## State Matrix
| State | Behavior |
|---|---|
| Loading | Skeleton cards and feed |
| Ready | Live operations board for on-ground control |
| Empty | Empty-state for calm track periods |
| Error | Critical alert panel with fallback content |

