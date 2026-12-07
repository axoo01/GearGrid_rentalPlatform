# GearGrid Architecture

This document is the team’s source of truth for GearGrid’s application structure and conventions.

## Tech Stack & Environment

- ASP.NET Core 10.0 Web API (`GearGrid.Api`) with controller-based `/api/*` endpoints.
- Entity Framework Core 10.0 using the Code-First workflow.
- SQL Server database: `GearGridDB`.
- JWT-based authentication is the API's default authentication scheme.
- Angular 22 standalone frontend (`GearGrid.Client`, zoneless, signals, SCSS, Vitest) served at `http://localhost:4200`; the API runs at `http://localhost:5249` (`http` launch profile).
- NuGet vulnerability warnings are not suppressed: when one appears, update or pin the package in `GearGrid.Api/GearGrid.Api.csproj`.

## Branch Baseline

- `main` is the repository's default and integration branch.
- Create new feature branches from the latest `main` branch (`feature/...`, `fix/...`), one task per branch.
- Never include Copilot or any AI assistant as a commit author or co-author, and never add attribution trailers. Do not add any `Co-authored-by` trailer unless explicitly requested by the repository owner.

## Folder Structure

- `GearGrid.Api/`: Pure ASP.NET Core Web API project containing domain models, EF Core data access and migrations, services, configuration, controllers, and static equipment images.
- `GearGrid.Api/Models/`: Six domain entities — `User`, `Company`, `Category`, `Equipment`, `RentalOrder`, and `RentalAgreement`.
- `GearGrid.Api/Data/`: `ApplicationDbContext.cs` defines the EF Core model; `DbInitializer.cs` applies migrations and seeds default categories and an Admin user on startup. `DemoDataSeeder.cs` runs on every Development start (elsewhere only when `Seed:DemoPassword` is set, which then is the password of every demo account) and adds whatever is missing: a test renter, two approved mock providers and six mock listings (company and listing names end in ` M`). Listings are matched by asset code and keep their name, description and image in sync with the seeder (mock company names and default terms too); other edits are kept.
- `GearGrid.Api/Services/`: Business logic and shared helpers. `BookingService` owns pricing, availability, order references, booking creation and stale-order expiry; `OrderStatuses` holds the order status constants.
- `GearGrid.Api/Controllers/`: API endpoint groups `auth`, `equipment`, `bookings`, `provider`, `admin`. All derive from `ApiControllerBase` (ProblemDetails helpers, `CurrentUserId()`, filter normalization).
- `GearGrid.Api/DTOs/`: Explicit request and response contracts, grouped by feature. `DTOs/Common/PagedResult.cs` holds the shared paging contract.
- `GearGrid.Api/Migrations/`: EF Core schema migrations and model snapshot.
- `GearGrid.Client/`: Angular frontend. `src/environments/` holds `apiBaseUrl` (`http://localhost:5249/api`); `src/app/core/` holds app-wide services (`config/api.config.ts` `API_BASE_URL` token, `http/` functional interceptors registered via `provideHttpClient(withInterceptors(...))`, `auth/token-storage.ts`, `theme/theme.service.ts`); `src/app/layout/` holds the shell (glass `Navbar`); `src/app/pages/` holds routed pages (lazy `loadComponent`); `src/styles/` holds `_tokens.scss` and `_base.scss`. `/login` and `/register` share one route (`pages/auth/auth-routing.ts` matcher) whose `AuthPage` shows the home page, inert, behind a compact glass modal; guards and the 401 handler keep redirecting to `/login?returnUrl=`. TypeScript models must mirror the C# DTOs 1:1 (camelCase JSON).

## API Conventions

- **JSON:** camelCase property names. Controllers never return EF entities, only DTOs.
- **Errors:** every error is RFC 7807 ProblemDetails (`application/problem+json`) with a `traceId`, including 401/403 from JWT auth, 404/405 route misses and unhandled exceptions. Read `detail` for the message. 400 validation failures are `ValidationProblemDetails` whose `errors` map uses **camelCase field keys** (matching Angular form control names) for JSON and multipart requests alike. Use `ApiControllerBase` helpers (`BadRequestProblem`, `NotFoundProblem`, `ConflictProblem`, `FieldProblem`) instead of anonymous `{ message }` objects.
- **Status codes:** 200 OK, 201 Created (with `Location`), 204 No Content, 400 validation/bad input, 401 not signed in, 403 wrong role, 404 not found (or not owned by the caller), 409 business-rule conflict (wrong state, no availability, duplicate, company not approved).
- **Documentation:** every action declares `[ProducesResponseType]` for its success and error responses; Swagger UI is at `/swagger` in Development.
- **Dates:** server timestamps (`createdAt`, `expiresAt`, `acceptedAt`, `verifiedAt`, and the auth token's `expiresAt`) are UTC and serialize with a trailing `Z`. Rental `startDate`/`endDate` are calendar dates sent as `yyyy-MM-ddT00:00:00` with no time zone; treat them as local dates. Rental days are inclusive (same-day pickup and return = 1 day), max 90 days.
- **Optional bodies:** order/company approve and reject accept an empty body (`POST` with no content); reject requires `notes`.

### Pagination: `PagedResult<T>`

Paginated endpoints accept `page` (default 1) and `pageSize` (default 12) and return:

```json
{ "items": [], "page": 1, "pageSize": 12, "totalCount": 0, "totalPages": 0 }
```

- Out-of-range input is **clamped silently**: `page >= 1`, `pageSize` within `1..50`.
- A `page` greater than `totalPages` returns an empty `items` array (with the real `totalCount`/`totalPages`).
- Lists are always deterministically ordered (a unique tiebreaker after the main sort key).
- Filter values (`status`, `role`) are case-insensitive; an unknown value returns 400 with a field error.

### Availability

- Availability is always computed from orders: units reserved by unexpired `Pending`, `Approved` and `Active` orders overlapping the requested dates (`BookingService.ReservingOrders`). `Equipment.AvailableQuantity` is a legacy column that bookings never update; do not use it.
- Catalog and provider lists report `availableQuantity` for today; `GET /api/equipment/{id}?startDate&endDate` reports it for a rental period.
- Equipment `status` is stored as `Available` or `Maintenance`. Provider responses show `Rented` when an `Available` item has no units free today; sending `Rented` back on update means `Available`.
- A provider cannot lower `totalQuantity` below the peak number of units reserved on any single day from today on.

## API Routes

`[R]` Renter, `[P]` Provider, `[A]` Admin, `[*]` any signed-in user, otherwise anonymous. `Paged` = returns `PagedResult<T>`.

### `/api/auth`

| Method | Route | Notes |
|---|---|---|
| POST | `/register` | `RegisterRequest` (role `Renter` or `Provider`, password ≥ 8 chars) → 201 `LoginResponse`: Renter `Authenticated`, Provider `MfaSetupRequired` |
| POST | `/login` | `LoginRequest` → `LoginResponse` (`status`: `Authenticated` with `auth`, or `MfaRequired` / `MfaSetupRequired` with `mfaToken`); 401 bad credentials; 429 too many wrong passwords from this address; 423 locked (only after a correct password) |
| POST | `/mfa/verify` `[mfa:login]` | `MfaVerifyRequest` (`code` or `recoveryCode`) → `LoginResponse` `Authenticated`; 400 wrong code; 423 locked |
| POST | `/mfa/setup` `[*]` or `[mfa:setup]` | → `MfaSetupResponse` (`qrCodeDataUri`, `manualEntryKey`, `otpAuthUri`); 409 if already on |
| POST | `/mfa/enable` `[*]` or `[mfa:setup]` | `MfaCodeRequest` → `MfaEnabledResponse` (`recoveryCodes` shown once + new `auth`); signs out other sessions |
| POST | `/mfa/disable` `[R]` | `MfaDisableRequest` (password + code) → new `AuthResponse`; 403 for Admin/Provider; 423 locked |
| POST | `/mfa/recovery-codes` `[*]` | `MfaCodeRequest` → `RecoveryCodesResponse` (replaces the old codes); 423 locked |
| GET | `/me` `[*]` | `CurrentUserDto` (incl. `twoFactorEnabled`, `twoFactorRequired`, `recoveryCodesLeft`) |

`[mfa:login]` / `[mfa:setup]` = the short `mfaToken` from login/register (audience `Jwt:MfaAudience`). It only works on these MFA endpoints; send it as `Authorization: Bearer` and keep it in memory, not storage.

### `/api/equipment` (public)

| Method | Route | Notes |
|---|---|---|
| GET | `/` | Paged `EquipmentListItemDto`. Filters: `keyword`, `categoryId`, `city`, `minPrice`, `maxPrice`, `inStockOnly` (default true), `sort` = `newest` \| `price-asc` \| `price-desc` \| `name` |
| GET | `/categories` | `CategoryDto[]` |
| GET | `/cities` | `string[]`: sorted, distinct cities with bookable equipment (approved companies, not in maintenance) |
| GET | `/{id}` | `EquipmentDetailDto`; optional `startDate` + `endDate` for period availability |

### `/api/bookings` `[R]`

| Method | Route | Notes |
|---|---|---|
| POST | `/quote` | `QuoteRequest` → `QuoteResponse` with agreement text and a `snapshotToken` valid 30 min |
| POST | `/` | `CreateBookingRequest` (`snapshotToken`, `acceptTerms`) → 201 `BookingOrderDto`; order is `Pending` with a 30-min hold (`expiresAt`) |
| GET | `/my` | Paged `BookingOrderDto`, newest first. `status` = `open` (Pending, Approved, Active) \| `past` (Completed, Rejected, Cancelled, Expired) |
| GET | `/my/summary` | `BookingSummaryDto`: `awaitingProvider`, `upcomingAndActive`, `totalBookings`, `confirmedSpend`, `nextUp` |
| GET | `/{id}` | `BookingOrderDto` (includes provider contact details, `providerNotes`, agreement text) |
| POST | `/{id}/cancel` | 204; 409 unless `Pending` |

### `/api/provider` `[P]`

| Method | Route | Notes |
|---|---|---|
| GET | `/company` | `CompanyDto`; 404 = no profile yet |
| POST | `/company` | `CompanyUpsertRequest` → 201 created / 200 updated. Editing a `Rejected` profile resubmits it as `Pending` |
| GET | `/equipment` | `ProviderEquipmentDto[]` (not paged); 404 no company, 409 company not approved |
| GET | `/equipment/{id}` | `ProviderEquipmentDto` |
| POST | `/equipment` | `multipart/form-data` `EquipmentUpsertRequest` (+ optional `image`, jpg/png/webp ≤ 3 MB) → 201 |
| PUT | `/equipment/{id}` | `multipart/form-data`; `status` = `Available` \| `Maintenance` |
| DELETE | `/equipment/{id}` | 204; 409 if the item has any orders (use `Maintenance` instead) |
| GET | `/orders` | Paged `ProviderOrderDto`. `status` = `pending` (default) \| `history` (Approved, Active, Completed, Rejected, Cancelled, Expired) |
| POST | `/orders/{id}/approve` | Optional body `{ notes }` → `ProviderOrderDto` |
| POST | `/orders/{id}/reject` | Body `{ notes }` required → `ProviderOrderDto` |
| POST | `/orders/{id}/activate` | `Approved` → `Active` |
| POST | `/orders/{id}/complete` | `Active` → `Completed` |

### `/api/admin` `[A]`

| Method | Route | Notes |
|---|---|---|
| GET | `/stats` | `AdminStatsDto` |
| GET / POST | `/categories` | `AdminCategoryDto[]` / `CategoryRequest` → 201 |
| PUT / DELETE | `/categories/{id}` | Update; delete returns 409 while equipment uses the category |
| GET | `/users` | Paged `AdminUserDto`. `role` = `Renter` \| `Provider` \| `Admin`; `search` matches name or email |
| GET | `/companies` | Paged `AdminCompanyDto`. `status` = `Pending` \| `Approved` \| `Rejected` |
| POST | `/companies/{id}/approve` | Optional body `{ notes }` → `AdminCompanyDto` |
| POST | `/companies/{id}/reject` | Body `{ notes }` required (stored as `adminNotes`) → `AdminCompanyDto` |
| GET | `/orders` | Paged `AdminOrderDto`. `status` = any order status |

### Status Values

- Order: `Pending` → `Approved` → `Active` → `Completed`; or `Rejected` (provider), `Cancelled` (renter, while Pending), `Expired` (Pending hold lapsed after 30 minutes).
- Company verification: `Pending`, `Approved`, `Rejected`.
- Equipment: `Available`, `Maintenance` (stored); `Rented` (derived, provider responses only).

### Known Gaps

- Orders store the rental amount (`totalAmount`) but not the deposit; the deposit agreed at booking is only in the agreement text. Showing it as a field needs a schema migration.
- `EquipmentDetailDto` has no provider contact details (address, phone, email, description) or company id. The details page shows company name, city and terms, and says contact details are shared after approval (they are on `BookingOrderDto`).
- `GET /api/equipment` has no company filter, so "More from this provider" searches by `keyword=<companyName>` and filters client-side by exact company name.
- `CreateBookingRequest` has no notes field, so renters can't add a message to a booking request; the client sends only `snapshotToken` and `acceptTerms`.
- Equipment images can be uploaded or replaced (the `image` field of the create/update multipart request) but not removed; there is no endpoint to clear `imageUrl`.

## Security & Configuration

- Keep `Jwt:Key` in user-secrets or a deployment secret store; never commit signing keys. `Jwt:Issuer`, `Jwt:Audience`, `Jwt:MfaAudience` and `Jwt:ExpireMinutes` are non-secret settings in `GearGrid.Api/appsettings.json`.

### Two-step verification (authenticator-app MFA)

- **Standard:** TOTP (RFC 6238): SHA-1, 6 digits, 30-second steps, works with Google/Microsoft Authenticator and similar apps. Not email or SMS codes. Implemented with `Otp.NET`; QR codes rendered server-side with `QRCoder`.
- **Who:** required for `Admin` and `Provider` (`AuthSecurity:MfaRequiredRoles`, which replaces that default when set); optional for `Renter`. A correct password for a required role without MFA returns `MfaSetupRequired` and a setup token instead of a session.
- **Login:** password → `mfaToken` (5 min) → code → session. The MFA token has a different audience (`GearGrid.Mfa`), handled by the `MfaPending` scheme, so normal endpoints reject it.
- **Codes:** the current step ±1 is accepted (clock drift); the last accepted step is stored, so a code can't be reused.
- **Parallel requests:** one-time state changes are single conditional `UPDATE`s (`ExecuteUpdateAsync`, success only when one row changed): storing a code's time step, marking a recovery code used, reserving an attempt before a code is checked, and turning MFA on. So two requests at the same moment can't both use one code or get extra guesses.
- **Secrets:** encrypted at rest with ASP.NET Core Data Protection (`TotpSecretProtected`). Outside Development the API refuses to start without `DataProtection:KeysPath` (`App_Data/keys` in `appsettings.Production.json`), so the key ring survives restarts and redeploys; losing it locks every enrolled user out of MFA.
- **Recovery codes:** 10 one-time codes (`XXXXX-XXXXX`), stored hashed with the password hasher, shown once. An admin can reset a user's MFA (`POST /api/admin/users/{id}/mfa/reset`).
- **Sessions:** every JWT carries the user's `sstamp` (security stamp) and `auth_method` (`pwd`/`mfa`). Each request checks the stamp against the database (one small query) and requires `auth_method=mfa` for MFA roles. Turning MFA on/off or an admin reset changes the stamp, which signs out all other sessions. Tokens issued before this existed have no stamp, so users sign in again once.
- **Brute force:**
  - **Passwords** (`PasswordThrottle`): 5 wrong passwords in a row for one email from one IP pause that email for that IP for 15 minutes (429). The account isn't locked, so a stranger can't lock someone out; the owner can still sign in from their own network. Unknown emails are counted the same way, and their password check takes as long as a real one, so neither the answers nor their timing reveal which emails exist.
  - **Second factor** (`LoginGuard`): wrong authenticator codes, wrong recovery codes, and wrong passwords or codes when turning MFA off or replacing recovery codes share a counter on the account; 5 in a row lock it for 15 minutes (423). These all need the password or a session first. A locked account is only reported after a correct password.
  - `register`, `login` and the MFA endpoints also allow 10 requests per minute per IP (429).
- **Passwords:** at least 8 characters.
- **Admin seed:** the `Admin@123` demo password is only used in Development. Elsewhere set `Seed:AdminPassword`; without it no admin is created. Every admin must set up MFA at first sign-in.
- **Clock:** tokens, codes and lockouts all use the injected `TimeProvider`, so tests can control time.
- **Authenticator apps and offline use:** codes are standard RFC 6238 TOTP (checked against the RFC test vectors in `TotpStandardTests`), so any authenticator app works: Google Authenticator, Microsoft Authenticator, Authy, 1Password, etc. The app computes codes on the phone from the shared secret and its clock, so it needs no internet or signal. The server's clock must be correct (NTP; cloud hosts do this), and codes from one 30-second step either side are accepted.

### Hardening

- **CORS:** only the origins in `Cors:AllowedOrigins` may call the API from a browser (Development: `http://localhost:4200` in `appsettings.Development.json`). The API refuses to start without it, and `*` is rejected. Methods: GET/POST/PUT/DELETE; headers: `Authorization`, `Content-Type`; no credentials (the JWT travels in the Authorization header, not a cookie). Call the API on `http://localhost:5249`; under the `https` launch profile, `UseHttpsRedirection` would redirect HTTP calls, which breaks CORS preflight.
- **Security headers** (`Services/SecurityHeaders.cs`) on every response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` (Swagger UI gets a relaxed policy in Development). HSTS outside Development. Kestrel sends no `Server` header (IIS adds its own).
- **One address in production** (`Services/ClientApp.cs`): when the Angular build is in `wwwroot`, the API serves it and returns `index.html` for page addresses such as `/browse`; `/api`, `/images` and missing files still return 404. That page's CSP allows only the site's own scripts, so no inline scripts in `index.html` (the theme script is `public/theme-init.js`). See [DEPLOYMENT.md](DEPLOYMENT.md).
- **Uploads:** equipment images are checked by content (`Services/ImageSignature.cs`: JPEG, PNG or WebP magic bytes), not by file name, max 3 MB, and saved under a random name with the extension of the real content.
- **Audit trail:** `Services/Auth/SecurityEvents.cs` writes every security event to the `GearGrid.Security` log category with a fixed event id and the client IP, and `Services/Auth/SecurityAuditTrail.cs` also saves each one to the `SecurityAuditLogs` table (time, event id and name, level, user id, IP, message) from a background queue, so the trail survives restarts and hosts that discard console output. Nothing deletes old rows yet. Event ids: 1000 registered, 1001 signed in, 1002 unknown account, 1003 wrong password, 1004 wrong MFA code, 1005 locked after wrong codes, 1006 attempt while locked, 1007 password attempts paused, 1008 attempt while paused, 1010–1014 MFA on/off/recovery code used/codes replaced/admin reset, 1020 session rejected, 1021 access denied (403), 1022 rate limited, 1030 upload rejected, 1040 company approved/rejected. Passwords, codes, secrets and tokens are never logged. Text from the client (file names, URL paths) has control characters and line breaks replaced and is shortened, so it can't add fake lines to the log.
- **Sessions:** JWTs last 2 hours (`Jwt:ExpireMinutes`); a token without an expiry is rejected. The client signs out when one expires. Every request re-checks the security stamp, so sessions can also be ended early (MFA changes, admin reset).
- **Production API address (client):** the Angular build reads `/config.json` at startup (`{ "apiBaseUrl": "https://…/api" }`, see `GearGrid.Client/config.example.json`), so the same build deploys anywhere. Without an address there it uses `environment.apiBaseUrl`: `/api` on the site's own address in production.
- **Production settings to provide:** `Jwt:Key`, `ConnectionStrings:DefaultConnection`, `Cors:AllowedOrigins`, `Seed:AdminPassword` (first start), `Seed:DemoPassword` (optional demo data), and `AllowedHosts` (the API's host name instead of `*`). `DataProtection:KeysPath` is `App_Data/keys` in Production; keep that folder across deployments.

## Database & EF Core Conventions

- `DeleteBehavior.Restrict` is configured on `Company` and `RentalOrder` foreign-key relationships to prevent SQL Server multiple-cascade-path errors.
- Unique indexes are defined on `User.Email` and `RentalOrder.OrderReference`.
- Timestamp columns (`CreatedAt`, `ExpiresAt`, `AcceptedAt`, `VerifiedAt`) are stored as UTC and read back with `DateTimeKind.Utc` via value converters in `ApplicationDbContext` (no schema change).
- Pending rental orders hold requested inventory for 30 minutes. Store the UTC deadline in `RentalOrder.ExpiresAt`; expire stale orders lazily (before order lists and lookups) and exclude expired pending orders from date-based availability.
- **Never alter table schemas directly in SSMS.** Update `GearGrid.Api/Models/`, create a migration with `Add-Migration`, and include the generated `GearGrid.Api/Migrations/` files in your changes. After pulling, apply migrations locally with `Update-Database` using `GearGrid.Api` as the default project.

## Roles

The supported user roles are `Renter`, `Provider`, and `Admin`. Self-registration allows `Renter` and `Provider` only.

## Frontend Design System: Apple-Inspired Liquid Glass

The Angular client adapts the team's proposed layout into a translucent "liquid glass" look with **Dark Mode (default)** and **Light Mode**.

- **Theming:** tokens are CSS custom properties on `:root` (dark) and overridden on `[data-theme="light"]`. The choice is persisted in `localStorage` and toggled from the navbar. Component styles use tokens only, never hard-coded hex colors.
- **Glass surfaces:** `background: var(--glass-bg)`, `backdrop-filter: var(--glass-blur)`, 1px `var(--glass-border)`, a specular inset highlight (`--glass-inner-glow`) and soft depth (`--glass-shadow`), over an ambient gradient page background (`--bg-gradient`). Honor `prefers-reduced-transparency` (opaque `--glass-bg-thick`) and `prefers-reduced-motion`.
- **The receipt ("paper") card** for quotes and bookings is a deliberate non-glass surface using the `--paper-*` tokens.
- **Status pills** map API status strings 1:1 to `--status-<lowercase status>` / `--status-<status>-bg` tokens.

| Group | Tokens | Dark (default) | Light |
|---|---|---|---|
| Background | `--bg-base`, `--bg-ambient-1/2/3`, `--bg-gradient` (the three ambient fields also drift slowly behind everything via `body::before`) | `#0b0c10` + amber/indigo/teal glows | `#f3f4f7` + stronger glows |
| Glass | `--glass-bg-thin`, `--glass-bg`, `--glass-bg-thick`, `--glass-bg-hover` | white at 4% / 7% / `rgba(22,24,30,.72)` / 10% | white at 45% / 62% / 80% / 78% |
| Glass edges & sheen | `--glass-border`, `--glass-highlight`, `--glass-inner-glow` (specular top/left, faint bottom reflection, inner glow), `--glass-sheen` (top-lit gradient laid over glass fills), `--glass-bg-nav` (clearer navbar glass), `--btn-gloss` (primary button highlight) | white 10% / 18%, sheen 7% | ink 8% / white 95%, sheen 50% |
| Blur & depth | `--glass-blur-sm/-/-lg` (12/24/40px + saturate), `--glass-shadow`, `--glass-shadow-lg`, `--scrim`, `--overlay-scrim` (dark in both themes, behind the auth modal) | deep black shadows | soft ink shadows |
| Text | `--text-primary`, `--text-secondary`, `--text-tertiary`, `--text-on-accent` | white 94% / 68% / 52% | ink 92% / 66% / 62% |
| Accent (amber) | `--accent-primary`, `-hover`, `-press`, `--accent-soft`, `--focus-ring` | `#f5a83c` | `#e08e1b` (contrast-adjusted) |
| Inputs | `--input-bg`, `--input-border`, `--input-border-focus`, `--input-placeholder` | white 5% / 12% | white 70% / ink 14% |
| Status | `--status-{pending,approved,active,completed,rejected,cancelled,expired,maintenance}` (+ `-bg`), `--danger`, `--text-on-danger` | amber, green, blue, zinc, red, zinc, orange | darker equivalents |
| Paper | `--paper-bg`, `--paper-text`, `--paper-text-muted`, `--paper-rule`, `--paper-accent`, `--paper-shadow`, `--paper-drop-shadow` (filter for the perforated receipt) | `#f4eee2` | `#fffaf0` |
| Media (text over photos) | `--media-ink`, `--media-ink-soft` (scrim stops), `--media-text`, `--media-text-secondary`, `--media-chip-bg`, `--media-chip-border`, `--media-sheen`, `--media-fallback` | white text on a dark ink scrim | same (a photo is always the backdrop) |
| Type | `--font-sans`, `--font-display`, `--font-mono`, `--fs-xs … --fs-hero`, `--fw-*`, `--tracking-tight` | Inter / SF Pro fallback, JetBrains Mono | same |
| Space & radius | `--space-1 … --space-8` (4–64px), `--radius-sm/md/lg/xl/pill` (10/14/22/28/999px), `--container-max` (1152px), `--nav-height` (76px: the floating navbar incl. its top gap; the home hero offsets by it to run under the bar) | | |
| Motion | `--ease-spring`, `--ease-out`, `--dur-fast/base/slow` (140/240/420ms) | | |

Small text on glass must keep at least 4.5:1 contrast, which is why `--text-tertiary` sits at 52% (dark, 4.8:1 on glass) and 62% (light, 4.9:1 on glass). The canonical token file is `GearGrid.Client/src/styles/_tokens.scss`; shared primitives (`.glass`, `.container`, `.btn`, `.btn--primary`, `.btn--ghost`, `.btn--icon`) are in `_base.scss`. The theme is stored under `localStorage["gg.theme"]` and applied before first paint by an inline script in `index.html`.

## Static Assets

- `GearGrid.Api/wwwroot/images/equipment/mock-*` contains tracked mock catalog images. They are 4:3 photos (1600×1195 JPG, under 200 KB), with the subject kept in the upper two-thirds because the card overlays its title on the bottom of the image.
- `GearGrid.Client/public/images/hero.jpg` is the home page hero background (served at `/images/hero.jpg`).
- User-uploaded equipment images are local runtime data and ignored by Git; do not commit them.
