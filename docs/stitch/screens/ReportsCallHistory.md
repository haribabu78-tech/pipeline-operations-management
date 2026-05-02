# ReportsCallHistory

## Component Map
1. `ModulePageLayout` (Reports tab)
2. Date/staff/type/search filter bar
3. `DataTable` with `CallTypeBadge` and call metadata columns
4. Cursor-based load-more action

## State Matrix
| State | Behavior |
|---|---|
| Loading | Table loading message and disabled pagination transition |
| Ready | Filtered records and next-page cursor handling |
| Empty | Empty table message for active filter set |
| Error | Inline critical banner; filter state preserved in URL |
