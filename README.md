# GearGrid

## Overview

GearGrid is a multi-provider equipment and event-essentials rental platform connecting local providers with renters looking for equipment and event essentials. Its backend is an ASP.NET Core Web API (`GearGrid.Api`) and its frontend is an Angular app (`GearGrid.Client`).

## Key Features

- **Renters:** Search and filter available inventory, review daily rates and provider details, and book rentals with digital rental agreements.
- **Providers:** Manage company profiles, list and update equipment with image uploads, and approve or decline incoming rental orders.
- **Admins:** Manage equipment categories, oversee registered users and companies, and monitor platform-wide orders.

## Tech Stack

- ASP.NET Core 10.0 Web API with controller-based endpoints
- Entity Framework Core 10.0 (Code-First)
- JWT-based authentication (default scheme)
- Swagger/OpenAPI in Development; CORS for Angular at `http://localhost:4200`

## Getting Started

1. Clone the repository and open the solution in Visual Studio.
2. Set `GearGrid.Api` as the startup project. In `GearGrid.Api/appsettings.json`, verify that `ConnectionStrings:DefaultConnection` points to your SQL Server instance and database.
3. Set a locally generated random JWT key of at least 32 bytes using user-secrets; do not put a real signing key in tracked settings:

   ```powershell
   dotnet user-secrets set "Jwt:Key" "<your locally generated secret>" --project GearGrid.Api\GearGrid.Api.csproj
   ```

4. In Visual Studio's Package Manager Console, select `GearGrid.Api` as the Default project and run:

   ```powershell
   Update-Database
   ```

5. Press **F5** to build and run the API. In Development, Swagger UI is available at `/swagger`.

On startup, `DbInitializer` applies pending migrations and seeds the default equipment categories and admin account if they are not already present. In Development, `DemoDataSeeder` also adds any missing demo data (it never removes or duplicates anything):

| Account | Password | What it has |
|---|---|---|
| `admin@geargrid.com` | `Admin@123` | Admin |
| `demo.events@geargrid.local` | `DemoProvider@123` | Approved provider `Kigali Event Gear M` (PA system, JBL speaker, tent, stage) |
| `demo.production@geargrid.local` | `DemoProvider@123` | Approved provider `Stage & Power Rentals M` (generator, projector) |
| `renter.test@geargrid.local` | `Renter@123` | Renter with no bookings |

Mock equipment names end in ` M`, their descriptions say they are mock data, and their images are tracked in `GearGrid.Api/wwwroot/images/equipment/mock-*`.

**Two-step verification:** Admin and Provider accounts must use an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password or any other TOTP app; it works offline). The first time you sign in as the admin or a demo provider you'll be asked to scan a QR code, enter the 6-digit code and save your recovery codes. After that, every sign-in asks for a code. If you lose access on a local database, an admin can reset it, or reset it in SQL by setting `TwoFactorEnabled = 0` and `TotpSecretProtected = NULL` for that user.

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md): `scripts\publish.ps1` builds the website and API into one zip, and all secrets are set on the host. GitHub Actions tests every push, and deploys `main` when the tests pass.

## Tests

API integration tests live in `GearGrid.Api.Tests` (xUnit). They host the real API in memory and use a throwaway SQL Server database that is created and dropped automatically:

```powershell
dotnet test
```

Locally they use `.\SQLEXPRESS` with Windows authentication. To use another server, set `GEARGRID_TEST_SQL` to a connection string with `{db}` where the database name goes.

EF Core CLI commands use the repository's local tool (`dotnet tool restore` once), e.g. `dotnet ef migrations add <Name> --project GearGrid.Api`. Visual Studio's `Add-Migration` works too.

## API Endpoint Groups

- `/api/auth` — register, login with authenticator-app two-step verification, recovery codes, and current-user identity.
- `/api/equipment` — public equipment catalog, categories, cities, and item details.
- `/api/bookings` — renter quotes, booking creation, order history and summary, and cancellation.
- `/api/provider` — provider company profile, equipment, and order handling.
- `/api/admin` — platform statistics, categories, users, companies, and orders.

The backend is API-only; the previous Razor Pages interface has been removed. API controllers use explicit DTOs rather than returning EF Core entities, return RFC 7807 ProblemDetails for every error, and use a shared `PagedResult<T>` for paginated lists. See [ARCHITECTURE.md](ARCHITECTURE.md) for the full route table and conventions.

## Frontend (GearGrid.Client)

Requires Node.js and the Angular CLI (`npm install -g @angular/cli`). With the API running on `http://localhost:5249`:

```powershell
cd GearGrid.Client
npm install
ng serve        # http://localhost:4200
ng build        # production build into dist/
ng test         # unit tests (Vitest)
```
