# Phase 1 Stabilization Audit

## Route and Action Matrix
| Area | Route / View | Status | Notes |
| --- | --- | --- | --- |
| Leads | `/leads/pool` | partial | Core listing works, but filter/query handling and action feedback are inconsistent. |
| Leads | `/leads/my` | partial | List behavior works, but empty/loading/error states need alignment with other views. |
| Leads | `/leads/callbacks` | partial | Same list stack as pool/my with duplicated filter mutation and action state handling. |
| Leads | `/leads/:leadId` | partial | Snapshot and feedback exist, but missing dedicated recoverable load state and assignment polish. |
| Leads | `/leads/analytics` | partial | Metrics render, but no dedicated empty/error state and helper logic lives in the page file. |
| Leads | `/leads/recent-logins` | partial | Conversion path exists, but branch/query handling and empty/error UX need stabilization. |
| Leads | `/leads/superfone` | broken | Duplicate event fetch path and integration state logic are mixed into the page component. |
| Workspaces | `/workspaces` | partial | Board hub is feature-rich, but load state, query state, and action runner logic are duplicated. |
| Workspaces | `/workspaces/:workspaceId` | partial | Board detail works, but status/favorites/localStorage helpers are embedded in the page. |
| Workspaces | `/workspaces/:workspaceId/task/:taskId` | partial | Task detail/chat works, but view-state handling overlaps with `TasksModule`. |
| Workspaces | `/workspaces/contacts` | partial | Contact CRUD exists, but empty/error/retry states rely on generic table messages only. |
| Workspaces | `/workspaces/recycle-bin` | partial | Restore/delete flows work, but section-level empty/error UX is inconsistent. |
| Tasks | `/tasks/my` | partial | Core list works, but filters and action-state management repeat board/todo patterns. |
| Tasks | `/tasks/board` | partial | Task creation and board listing work, but workspace/user context loading is duplicated. |
| Tasks | `/tasks/overdue` | partial | Reuses list stack with duplicated filter/query wiring. |
| Tasks | `/tasks/:taskId` | partial | Detail/chat works, but no shared detail-state abstraction with Workspaces. |
| Tasks | `/tasks/todos` | partial | Todo filters and actions work, but query-param mutation and section states are duplicated. |

## Duplication Clusters
- Async action runner logic is duplicated in `LeadsModule`, `TasksModule`, and `WorkspacesModule`.
- Query-param read/write logic is repeated across all three modules.
- Task/workspace status normalization, localStorage parsing, and fallback user construction are duplicated between Tasks and Workspaces.
- Leads integration state helpers for recent-logins, Superfone, and Interakt live in page-level code instead of a dedicated service/normalizer layer.
- Loading, empty, and recoverable error states are inconsistent across list, detail, contacts, recycle bin, and analytics views.

## Phase 1 Backlog Derived From Audit
- Extract shared async action, feedback banner, and content state helpers.
- Extract shared query-param helpers and task/workspace utility functions.
- Move lead integration normalization into testable service-boundary modules.
- Refactor Leads, Workspaces, and Tasks to consume shared helpers and consistent section states.
- Add unit coverage for lead normalizers, query-param helpers, task/workspace status storage helpers, and async content states.
