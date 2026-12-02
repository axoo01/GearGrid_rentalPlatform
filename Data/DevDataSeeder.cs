using GearGrid.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Data;

public static class DevDataSeeder
{
    private const string DemoProviderPassword = "DemoProvider@123";

    public static async Task SeedAsync(IServiceProvider serviceProvider)
    {
        await using var scope = serviceProvider.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

        if (await context.Equipment.AnyAsync())
        {
            return;
        }

        var categories = await context.Categories.ToDictionaryAsync(category => category.CategoryName);
        var requiredCategoryNames = new[]
        {
            "Audio & Lighting",
            "Tents & Seating",
            "Power & Generators",
            "Cameras & AV",
            "Staging & Rigging"
        };
        var missingCategories = requiredCategoryNames.Where(name => !categories.ContainsKey(name)).ToArray();
        if (missingCategories.Length > 0)
        {
            throw new InvalidOperationException($"Cannot seed demo equipment. Missing categories: {string.Join(", ", missingCategories)}.");
        }

        var providerDefinitions = new[]
        {
            (Email: "demo.events@geargrid.local", Name: "Demo Events Provider", Phone: "+250780000101", CompanyName: "[MOCK] Kigali Event Gear", Registration: "MOCK-KEG-001", City: "Kigali", Address: "KG 7 Ave, Kigali"),
            (Email: "demo.production@geargrid.local", Name: "Demo Production Provider", Phone: "+250780000102", CompanyName: "[MOCK] Stage & Power Rentals", Registration: "MOCK-SPR-002", City: "Kigali", Address: "KN 5 Rd, Kigali")
        };

        var passwordHasher = new PasswordHasher<User>();
        var providers = new List<(User User, Company Company)>();
        foreach (var definition in providerDefinitions)
        {
            var user = await context.Users.FirstOrDefaultAsync(candidate => candidate.Email == definition.Email);
            if (user is null)
            {
                user = new User
                {
                    FullName = definition.Name,
                    Email = definition.Email,
                    PhoneNumber = definition.Phone,
                    Role = "Provider"
                };
                user.PasswordHash = passwordHasher.HashPassword(user, DemoProviderPassword);
                context.Users.Add(user);
                await context.SaveChangesAsync();
            }
            else if (user.Role != "Provider")
            {
                throw new InvalidOperationException($"The demo account {definition.Email} exists but is not a Provider.");
            }

            var company = await context.Companies.FirstOrDefaultAsync(candidate => candidate.OwnerUserId == user.UserId);
            if (company is null)
            {
                company = new Company
                {
                    OwnerUserId = user.UserId,
                    CompanyName = definition.CompanyName,
                    RegistrationNumber = definition.Registration,
                    Description = "Development demo provider. This mock company and its listings are sample data.",
                    BusinessPhone = definition.Phone,
                    BusinessEmail = definition.Email,
                    City = definition.City,
                    PhysicalAddress = definition.Address,
                    DefaultTermsAndConditions = "[MOCK] Please treat this listing and rental agreement as demonstration data only.",
                    VerificationStatus = "Approved",
                    VerifiedAt = DateTime.UtcNow
                };
                context.Companies.Add(company);
                await context.SaveChangesAsync();
            }

            providers.Add((user, company));
        }

        var equipmentItems = new[]
        {
            new Equipment
            {
                Company = providers[0].Company,
                Category = categories["Audio & Lighting"],
                Name = "[MOCK] Portable PA System",
                SerialOrAssetCode = "MOCK-PA-001",
                Description = "A portable PA setup for presentations, small events, and outdoor gatherings.",
                DailyRate = 45000m,
                SecurityDeposit = 100000m,
                TotalQuantity = 2,
                AvailableQuantity = 2,
                Status = "Available",
                ImageUrl = "/images/equipment/mock-pa-system.svg"
            },
            new Equipment
            {
                Company = providers[0].Company,
                Category = categories["Tents & Seating"],
                Name = "[MOCK] 4×4m Event Tent",
                SerialOrAssetCode = "MOCK-TENT-001",
                Description = "A weather-resistant event tent suited to garden parties and small functions.",
                DailyRate = 60000m,
                SecurityDeposit = 120000m,
                TotalQuantity = 3,
                AvailableQuantity = 3,
                Status = "Available",
                ImageUrl = "/images/equipment/mock-event-tent.svg"
            },
            new Equipment
            {
                Company = providers[1].Company,
                Category = categories["Power & Generators"],
                Name = "[MOCK] 3kVA Portable Generator",
                SerialOrAssetCode = "MOCK-GEN-001",
                Description = "A compact generator for temporary event power and essential equipment.",
                DailyRate = 55000m,
                SecurityDeposit = 150000m,
                TotalQuantity = 2,
                AvailableQuantity = 2,
                Status = "Available",
                ImageUrl = "/images/equipment/mock-generator.svg"
            },
            new Equipment
            {
                Company = providers[1].Company,
                Category = categories["Cameras & AV"],
                Name = "[MOCK] HD Projector & Screen",
                SerialOrAssetCode = "MOCK-AV-001",
                Description = "An HD projector and portable screen for meetings, training, and event playback.",
                DailyRate = 70000m,
                SecurityDeposit = 180000m,
                TotalQuantity = 1,
                AvailableQuantity = 1,
                Status = "Available",
                ImageUrl = "/images/equipment/mock-projector.svg"
            },
            new Equipment
            {
                Company = providers[0].Company,
                Category = categories["Staging & Rigging"],
                Name = "[MOCK] Modular Stage Platform",
                SerialOrAssetCode = "MOCK-STAGE-001",
                Description = "Modular stage sections for a small performance area or presentation platform.",
                DailyRate = 80000m,
                SecurityDeposit = 200000m,
                TotalQuantity = 4,
                AvailableQuantity = 4,
                Status = "Available",
                ImageUrl = "/images/equipment/mock-stage.svg"
            }
        };

        context.Equipment.AddRange(equipmentItems);
        await context.SaveChangesAsync();
    }
}
