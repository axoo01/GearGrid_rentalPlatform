# GearGrid Project Rules

Read `ARCHITECTURE.md` first. It is the source of truth for the route table, API conventions and the design token system.

## Architecture & Monorepo Layout

- `GearGrid.Api/`: ASP.NET Core 10.0 Web API (C#, EF Core, SQL Server, JWT Bearer auth). Runs at `http://localhost:5249`. Do NOT modify backend endpoints unless explicitly asked.
- `GearGrid.Client/`: Angular standalone frontend (Signals, Reactive Forms, Tailwind CSS or plain CSS tokens, `HttpClient` with a functional `HttpInterceptor`). Runs at `http://localhost:4200` (the only CORS origin).
- Before writing frontend services or interfaces, inspect `GearGrid.Api/Controllers/` and `GearGrid.Api/DTOs/` so TypeScript models match the C# DTOs 1:1 (camelCase JSON).

## API Contract (for frontend work)

- **Errors are always RFC 7807 ProblemDetails.** Show `detail` to the user; on 400, map `errors` (camelCase keys) onto form controls. 401 → sign out / go to login; 403 → wrong role.
- **Paginated lists return `PagedResult<T>`** = `{ items, page, pageSize, totalCount, totalPages }`. `pageSize` is clamped to 1..50; a page past the end returns empty `items`. Paginated: `GET /api/equipment`, `/api/bookings/my`, `/api/provider/orders`, `/api/admin/users`, `/api/admin/companies`, `/api/admin/orders`.
- **City filter:** `GET /api/equipment/cities` returns `string[]`.
- **Renter dashboard:** totals and "next up" come from `GET /api/bookings/my/summary`, not from summing a page of orders.
- **Dates:** UTC timestamps end in `Z`; rental `startDate`/`endDate` are calendar dates (no time zone). Pending orders expire at `expiresAt` (30-minute hold); show a countdown.
- **Equipment edit forms** may send back `status: "Rented"` (it means Available). Equipment create/update is `multipart/form-data`.
- Order/company approve can be POSTed with no body; reject requires `{ notes }`.

## Backend Conventions (when backend changes are requested)

- Controllers derive from `ApiControllerBase`; return errors via `BadRequestProblem` / `NotFoundProblem` / `ConflictProblem` / `FieldProblem`, never anonymous `{ message }` objects.
- Every action declares `[ProducesResponseType]` for its success and error responses.
- Paginated endpoints take `page`/`pageSize`, build a `PageRequest` and call `ToPagedResultAsync` with a deterministic order.
- Availability comes from `BookingService` (`ReservingOrders`, `GetUnitsAvailableAsync`, `GetReservedUnitsAsync`). Never use `Equipment.AvailableQuantity`.
- Schema changes go through EF migrations, never SSMS.
- Verify with `dotnet build` (0 errors) before finishing. If the API is running, it locks `bin/`; build to another folder with `dotnet build -o <temp dir>`.

## Design System: Apple-Inspired Liquid Glass (Dark + Light Mode)

- Primary aesthetic: Apple Liquid Glass / liquid morphism. Translucent layered glass surfaces (`backdrop-filter: blur(...)`), specular 1px top/left highlight borders, soft ambient depth shadows, smooth spring-like transitions, and high-contrast legible typography.
- Dual themes: **Dark Mode** (default) on `:root` and **Light Mode** on `[data-theme="light"]`, via CSS custom properties, persisted in `localStorage`, with a theme toggle in the navbar.
- Never hardcode hex colors inside component styles. Always use the semantic tokens defined in `ARCHITECTURE.md`: `--bg-*`, `--glass-*`, `--text-*`, `--accent-*`, `--input-*`, `--status-*`, `--paper-*`, `--font-*`/`--fs-*`/`--fw-*`, `--space-*`, `--radius-*`, `--ease-*`/`--dur-*`.
- The quote/booking receipt card is the one deliberate non-glass surface (`--paper-*` tokens).
- Status pills map API status strings to `--status-<lowercase status>` tokens.
- Respect `prefers-reduced-transparency` and `prefers-reduced-motion`; keep small text at 4.5:1 contrast or better.

## Workflow

- Work strictly one task at a time on feature branches created from the latest `main` (`feature/angular-...`, `fix/...`).
- Never add `Co-authored-by` trailers (or any AI attribution) to Git commits or PR descriptions.
- Never commit secrets (`Jwt:Key` lives in user-secrets) or user-uploaded images.
