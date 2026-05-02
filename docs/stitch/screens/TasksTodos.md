# TasksTodos

## Component Map
1. `ModulePageLayout` (Tasks tab)
2. Todo summary cards
3. Todo filter bar (`todoStatus`, assignee, search)
4. Todo create form
5. Todo list table with status toggle and delete actions

## State Matrix
| State | Behavior |
|---|---|
| Loading | Form remains usable, table shows loading message |
| Ready | CRUD actions available under role constraints |
| Empty | Empty table message without breaking shell |
| Error | Inline critical banner while preserving filters |
