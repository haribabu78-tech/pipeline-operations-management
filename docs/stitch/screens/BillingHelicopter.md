# BillingHelicopter

## Component Map
1. `ModulePageLayout` (Billing tab)
2. KPI summary cards for activity/payment health
3. Payment-send form (Owner/Admin)
4. Activity catalog table (read/write by RBAC)
5. Payment history table

## State Matrix
| State | Behavior |
|---|---|
| Loading | Existing content preserved with loading indicators |
| Ready | End-to-end activity + payment workflows available |
| Empty | Empty table states for activities/payments |
| Error | Inline critical banner, no tab-level crash |
