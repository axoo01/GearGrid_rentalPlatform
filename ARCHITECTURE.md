# GearGrid Architecture

This document is the team’s source of truth for GearGrid’s application structure and conventions.

## Tech Stack & Environment

- ASP.NET Core 10.0 Web API (`GearGrid.Api`) with controller-based `/api/*` endpoints.
- Entity Framework Core 10.0 using the Code-First workflow.
- SQL Server database: `GearGridDB`.
- JWT-based authentication is the API's default authentication scheme.
- NuGet warnings `NU1902;NU1903` are suppressed in `GearGrid.Api/GearGrid.Api.csproj`.

## Branch Baseline

- `main` is the repository's default and integration branch.
- Create new feature branches from the latest `main` branch.
- Never include Copilot as a commit author or co-author, and never add Copilot attribution trailers. Do not add any `Co-authored-by` trailer unless explicitly requested by the repository owner.

## Folder Structure

- `GearGrid.Api/`: Pure ASP.NET Core Web API project containing domain models, EF Core data access and migrations, services, configuration, controllers, and static equipment images. The legacy Razor Pages UI has been removed; Angular is a separate frontend stage.
- `GearGrid.Api/Models/`: Six domain entities — `User`, `Company`, `Category`, `Equipment`, `RentalOrder`, and `RentalAgreement`.
- `GearGrid.Api/Data/`: `ApplicationDbContext.cs` defines the EF Core model; `DbInitializer.cs` applies migrations and seeds default categories and an Admin user on startup. `DevDataSeeder.cs` adds clearly labeled mock provider listings only in Development when no equipment exists.
- `GearGrid.Api/Services/`: Business logic and shared helpers.
- `GearGrid.Api/Controllers/`: API endpoint groups: `auth`, `equipment`, `bookings`, `provider`, and `admin`.
- `GearGrid.Api/DTOs/`: Explicit request and response contracts, grouped by API feature.
- `GearGrid.Api/Migrations/`: EF Core schema migrations and model snapshot.

## Web API Refactor

- Work from `refactor/web-api`, created from the latest `main` after the Admin module was merged.
- The backend is a pure Web API with Development Swagger and CORS configured for the Angular client at `http://localhost:4200`.
- API groups: `/api/auth` for registration/login/current identity; `/api/equipment` for public catalog; `/api/bookings` for renter quotes and orders; `/api/provider` for provider company, equipment, and order management; `/api/admin` for platform administration.
- Keep `Jwt:Key` in user-secrets or a deployment secret store; never commit signing keys. `Jwt:Issuer`, `Jwt:Audience`, and `Jwt:ExpireMinutes` are non-secret settings in `GearGrid.Api/appsettings.json`.
- Do not add `Co-authored-by` trailers unless explicitly requested by the repository owner.

## Database & EF Core Conventions

- `DeleteBehavior.Restrict` is configured on `Company` and `RentalOrder` foreign-key relationships to prevent SQL Server multiple-cascade-path errors.
- Unique indexes are defined on `User.Email` and `RentalOrder.OrderReference`.
- Pending rental orders hold requested inventory for 30 minutes. Store the UTC deadline in `RentalOrder.ExpiresAt`; expire stale orders lazily and exclude expired pending orders from date-based availability.
- **Never alter table schemas directly in SSMS.** Update `GearGrid.Api/Models/`, create a migration with `Add-Migration`, and include the generated `GearGrid.Api/Migrations/` files in your changes. After pulling, apply migrations locally with `Update-Database` using `GearGrid.Api` as the default project.

## Roles

The supported user roles are `Renter`, `Provider`, and `Admin`.

## Static Assets

- `GearGrid.Api/wwwroot/images/equipment/mock-*` contains tracked mock catalog images.
- User-uploaded equipment images are local runtime data and ignored by Git; do not commit them.
