# GearGrid

## Overview

GearGrid is a multi-provider equipment and event-essentials rental platform connecting local providers with renters looking for equipment and event essentials. The existing ASP.NET Core Razor Pages application is being incrementally refactored into a Web API, with an Angular frontend planned for a later stage.

## Key Features

- **Renters:** Search and filter available inventory, review daily rates and provider details, and book rentals with digital rental agreements.
- **Providers:** Manage company profiles, list and update equipment with image uploads, and approve or decline incoming rental orders.
- **Admins:** Manage equipment categories, oversee registered users and companies, and monitor platform-wide orders.

## Tech Stack

- ASP.NET Core 10.0 with Razor Pages retained during the transition and Web API controller/Swagger support enabled
- Entity Framework Core 10.0 (Code-First)
- JWT bearer authentication for `/api` routes and cookie authentication for existing Razor Pages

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

5. Press **F5** to build and run the application. In Development, Swagger UI is available at `/swagger`.

On startup, `DbInitializer` applies pending migrations and seeds the default equipment categories and admin account if they are not already present. Controllers, Swagger, JWT validation, and Angular CORS support are configured, but business API endpoints and token issuance are not implemented yet. Razor Pages remain available as a reference during the staged migration.
