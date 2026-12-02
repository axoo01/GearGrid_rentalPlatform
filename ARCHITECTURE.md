# GearGrid Architecture

This document is the team’s source of truth for GearGrid’s application structure and conventions.

## Tech Stack & Environment

- ASP.NET Core 10.0 with Razor Pages.
- Entity Framework Core 10.0 using the Code-First workflow.
- SQL Server database: `GearGridDB`.
- NuGet warnings `NU1902;NU1903` are suppressed in `GearGrid.csproj`.

## Branch Baseline

- `main` is the repository's default and integration branch.
- Create new feature branches from the latest `main` branch.
- Do not add `Co-authored-by` trailers to commit messages unless explicitly requested by the repository owner.

## Folder Structure

- `GearGrid.Api/`: Backend application project. Domain models, EF Core data access and migrations, services, configuration, and the current Razor Pages host are grouped here while the backend is incrementally refactored into a Web API.
- `GearGrid.Api/Models/`: Six domain entities — `User`, `Company`, `Category`, `Equipment`, `RentalOrder`, and `RentalAgreement`.
- `GearGrid.Api/Data/`: `ApplicationDbContext.cs` defines the EF Core model; `DbInitializer.cs` applies migrations and seeds default categories and an Admin user on startup. `DevDataSeeder.cs` adds clearly labeled mock provider listings only in Development when no equipment exists.
- `GearGrid.Api/Services/`: Business logic and shared helpers.
- `GearGrid.Api/Pages/`: Existing Razor Pages retained during the staged API conversion; the Angular frontend is a later stage.
- `GearGrid.Api/Migrations/`: EF Core schema migrations and model snapshot.

## Web API Refactor

- Work from `refactor/web-api`, created from the latest `main` after the Admin module was merged.
- Move and API-conversion work should be committed in small, independently verifiable stages.
- The backend project has controller support, Development Swagger, JWT validation for `/api` routes, and an Angular CORS policy. Existing Razor Pages remain available and use cookie authentication during the transition.
- Keep `Jwt:Key` in user-secrets or a deployment secret store; never commit signing keys. `Jwt:Issuer`, `Jwt:Audience`, and `Jwt:ExpireMinutes` are non-secret settings in `GearGrid.Api/appsettings.json`.
- Business API endpoints and token issuance are added in later stages; Swagger currently documents the API host without those endpoints.
- Do not add `Co-authored-by` trailers unless explicitly requested by the repository owner.

## Database & EF Core Conventions

- `DeleteBehavior.Restrict` is configured on `Company` and `RentalOrder` foreign-key relationships to prevent SQL Server multiple-cascade-path errors.
- Unique indexes are defined on `User.Email` and `RentalOrder.OrderReference`.
- Pending rental orders hold requested inventory for 30 minutes. Store the UTC deadline in `RentalOrder.ExpiresAt`; expire stale orders lazily and exclude expired pending orders from date-based availability.
- **Never alter table schemas directly in SSMS.** Update `GearGrid.Api/Models/`, create a migration with `Add-Migration`, and include the generated `GearGrid.Api/Migrations/` files in your changes. After pulling, apply migrations locally with `Update-Database` using `GearGrid.Api` as the default project.

## Roles

The supported user roles are `Renter`, `Provider`, and `Admin`.

## UI & Design System (Liquid Morphism)

- Define reusable CSS tokens and utility classes in `GearGrid.Api/wwwroot/css/site.css` while the legacy Razor UI remains in the backend project.
- Use a Liquid Morphism / frosted-glass aesthetic: `backdrop-filter: blur(...)`, translucent `rgba` surfaces, subtle 1px light borders, soft ambient shadows, crisp geometric typography, and high-contrast readable text.
- Existing Razor Pages inherit `GearGrid.Api/Pages/Shared/_Layout.cshtml`; preserve shared glassmorphism classes until the Angular frontend replaces them.
