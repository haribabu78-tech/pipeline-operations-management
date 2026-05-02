# ReportsInsights

## Component Map
1. `ModulePageLayout` (Reports tab)
2. `MetricStrip` (outgoing/incoming/connected/missed)
3. Per-staff insights `DataTable`
4. Shared date + staff filters

## State Matrix
| State | Behavior |
|---|---|
| Loading | Metrics and table in loading mode |
| Ready | Aggregated summary + ranked staff insights |
| Empty | Summary zeros and empty table message |
| Error | Inline critical banner with non-destructive recovery |
