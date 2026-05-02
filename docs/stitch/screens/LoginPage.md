# LoginPage

## Component Map
1. Intro panel (brand + role hints)
2. Auth form panel
3. Email input
4. Password input with show/hide control
5. Submit button
6. Error banner (`aria-live`)

## State Matrix
| State | Behavior |
|---|---|
| Idle | Inputs enabled, submit available |
| Loading | Submit disabled, label shows signing in |
| Error | Error banner shown in critical tone |
| Authenticated | Redirect to role home route |

