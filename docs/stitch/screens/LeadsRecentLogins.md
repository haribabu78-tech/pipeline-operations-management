# LeadsRecentLogins

## Component Map
1. `ModulePageLayout` (Leads tab)
2. `MetricStrip` (total + source counts)
3. Search/filter bar inherited from module context
4. `DataTable` rows with `SourceBadge` and row actions (`ActionIconButton` + call link)

## State Matrix
| State | Behavior |
|---|---|
| Loading | Table loading message, actions disabled |
| Ready | Recent login records visible, conversion action available |
| Empty | Empty table message with no blocking error |
| Error | Inline critical banner with retry via page refresh/filter change |
