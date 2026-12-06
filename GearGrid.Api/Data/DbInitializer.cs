using GearGrid.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Data;

public static class DbInitializer
{
    /// <summary>Only used when running in Development. Production must supply Seed:AdminPassword.</summary>
    public const string DevelopmentAdminPassword = "Admin@123";

    public const string AdminEmail = "admin@geargrid.com";

    /// <summary>
    /// Applies migrations, seeds the default categories, and creates the admin account when there is none and
    /// <paramref name="adminPassword"/> is given. The admin must set up an authenticator app at first sign-in.
    /// </summary>
    public static async Task SeedAsync(ApplicationDbContext context, string? adminPassword, ILogger logger)
    {
        await context.Database.MigrateAsync();

        if (!await context.Categories.AnyAsync())
        {
            context.Categories.AddRange(
                new Category
                {
                    CategoryName = "Audio & Lighting",
                    Description = "Audio equipment and event lighting."
                },
                new Category
                {
                    CategoryName = "Tents & Seating",
                    Description = "Shelter, tables, and seating for events."
                },
                new Category
                {
                    CategoryName = "Power & Generators",
                    Description = "Generators and portable power equipment."
                },
                new Category
                {
                    CategoryName = "Cameras & AV",
                    Description = "Cameras, displays, and audiovisual equipment."
                },
                new Category
                {
                    CategoryName = "Staging & Rigging",
                    Description = "Stage platforms and rigging equipment."
                });

            await context.SaveChangesAsync();
        }

        if (await context.Users.AnyAsync(user => user.Role == "Admin"))
        {
            return;
        }

        if (string.IsNullOrWhiteSpace(adminPassword))
        {
            logger.LogWarning("No admin account exists and Seed:AdminPassword is not set, so none was created.");
            return;
        }

        var adminUser = new User
        {
            FullName = "System Admin",
            Email = AdminEmail,
            PhoneNumber = "0780000000",
            Role = "Admin"
        };
        adminUser.PasswordHash = new PasswordHasher<User>().HashPassword(adminUser, adminPassword);

        context.Users.Add(adminUser);
        await context.SaveChangesAsync();
    }
}
