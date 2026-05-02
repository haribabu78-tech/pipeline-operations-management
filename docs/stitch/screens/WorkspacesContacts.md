# WorkspacesContacts

## Component Map
1. `ModulePageLayout` (Workspaces tab)
2. Contact summary cards
3. Search filter (`q`)
4. Create/edit contact form
5. Contact table with RBAC-aware actions

## State Matrix
| State | Behavior |
|---|---|
| Loading | Existing list context retained with loading message |
| Ready | Persisted contacts + create/update/delete flow |
| Empty | Empty table message for current search |
| Error | Inline critical banner with safe retry path |
