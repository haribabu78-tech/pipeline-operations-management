# CashierDashboard

## Component Map
1. `AppShell`
2. KPI row: Transactions Today, Revenue Today, Refunds Today, Average Invoice
3. Primary actions: New Transaction, Process Refund, Reconcile Shift
4. Activity stream panel
5. Alerts and recovery panel

## State Matrix
| State | Behavior |
|---|---|
| Loading | Skeleton metrics and placeholders |
| Ready | POS-oriented decision dashboard |
| Empty | Empty-state for no transaction feed |
| Error | Error banner and safe fallback |

