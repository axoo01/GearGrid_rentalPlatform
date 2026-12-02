# GearGrid

## Overview

GearGrid is a multi-provider equipment and event-essentials rental platform connecting local providers with renters looking for equipment and event essentials. The existing ASP.NET Core Razor Pages application is being incrementally refactored into a Web API, with an Angular frontend planned for a later stage.

## Key Features

- **Renters:** Search and filter available inventory, review daily rates and provider details, and book rentals with digital rental agreements.
- **Providers:** Manage company profiles, list and update equipment with image uploads, and approve or decline incoming rental orders.
- **Admins:** Manage equipment categories, oversee registered users and companies, and monitor platform-wide orders.

## Tech Stack

- ASP.NET Core 10.0 (Razor Pages)
- Entity Framework Core 10.0 (Code-First)

## Getting Started

1. Clone the repository and open the solution in Visual Studio.
2. Set `GearGrid.Api` as the startup project. In `GearGrid.Api/appsettings.json`, verify that `ConnectionStrings:DefaultConnection` points to your SQL Server instance and database.
3. In Visual Studio's Package Manager Console, select `GearGrid.Api` as the Default project and run:

   ```powershell
   Update-Database
   ```

4. Press **F5** to build and run the current application.

On startup, `DbInitializer` applies pending migrations and seeds the default equipment categories and admin account if they are not already present. The application project is under `GearGrid.Api/`; this directory move is a refactor stage and does not yet expose the system as a Web API or include Swagger.
