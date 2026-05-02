# AdminTelecallers

## Component Map
1. `ModulePageLayout` (Admin tab)
2. Telecaller filter controls (`q`, `status`)
3. Telecaller create form (Owner/Admin only)
4. `DataTable` with status, last login, and RBAC-aware actions

## State Matrix
| State | Behavior |
|---|---|
| Loading | Filter + table stay visible, rows show loading message |
| Ready | Telecaller list + CRUD actions per role |
| Empty | Empty table message for current filters |
| Error | Inline critical banner with filter-preserving recovery |
