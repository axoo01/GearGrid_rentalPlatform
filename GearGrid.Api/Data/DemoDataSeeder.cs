using GearGrid.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Data;

/// <summary>
/// Demo data: two approved mock providers with six equipment listings, and a test renter.
/// Runs on every Development start, and elsewhere only when Seed:DemoPassword is set. It only fills in what is
/// missing, so it is safe on existing databases; passwords of existing accounts are never changed.
/// Mock listings are matched by asset code; their name, description and image are kept in sync with the
/// definitions below, while everything else (rates, quantities, status) is left as edited. Mock company
/// names and default terms are kept in sync the same way.
/// Mock company and equipment names end in " M" and their images live in wwwroot/images/equipment/mock-*.
/// </summary>
public static class DemoDataSeeder
{
    private const string DemoProviderPassword = "DemoProvider@123";
    private const string TestRenterPassword = "Renter@123";
    private const string MockDescriptionNote = " (Mock data for development and testing.)";
    private const string MockCompanyDescription = "Development demo provider. This mock company and its listings are sample data.";
    private const string MockCompanyTerms = "Please treat this listing and rental agreement as demonstration data only.";

    private sealed record ProviderSeed(string Email, string Name, string Phone, string CompanyName, string Registration, string City, string Address);

    private sealed record EquipmentSeed(
        int Provider,
        string Category,
        string Name,
        string AssetCode,
        string Description,
        decimal DailyRate,
        decimal SecurityDeposit,
        int TotalQuantity,
        string ImageUrl);

    private static readonly ProviderSeed[] Providers =
    {
        new("demo.events@geargrid.local", "Demo Events Provider", "+250780000101", "Kigali Event Gear M", "MOCK-KEG-001", "Kigali", "KG 7 Ave, Kigali"),
        new("demo.production@geargrid.local", "Demo Production Provider", "+250780000102", "Stage & Power Rentals M", "MOCK-SPR-002", "Kigali", "KN 5 Rd, Kigali"),
    };

    private static readonly EquipmentSeed[] EquipmentItems =
    {
        new(0, "Audio & Lighting", "Portable PA System M", "MOCK-PA-001",
            "A portable PA set with two speakers on stands, a powered mixer, a wired microphone and cables. Suits presentations, small events and outdoor gatherings.",
            45000m, 100000m, 2, "/images/equipment/mock-pa-system.jpg"),
        new(0, "Tents & Seating", "4×4m Event Tent M", "MOCK-TENT-001",
            "A weather-resistant marquee with removable windowed side walls, suited to garden parties and small functions.",
            60000m, 120000m, 3, "/images/equipment/mock-event-tent.jpg"),
        new(1, "Power & Generators", "3kVA Portable Generator M", "MOCK-GEN-001",
            "A compact generator for temporary event power and essential equipment.",
            55000m, 150000m, 2, "/images/equipment/mock-generator.jpg"),
        new(1, "Cameras & AV", "HD Projector & Screen M", "MOCK-AV-001",
            "An HD projector and portable screen for meetings, training and event playback.",
            70000m, 180000m, 1, "/images/equipment/mock-projector.jpg"),
        new(0, "Staging & Rigging", "Modular Stage Platform M", "MOCK-STAGE-001",
            "Modular stage decks on adjustable aluminium legs with access steps, for a performance area or presentation platform.",
            80000m, 200000m, 4, "/images/equipment/mock-stage.jpg"),
        new(0, "Audio & Lighting", "JBL Speaker with Mic M", "MOCK-SPK-001",
            "A portable party speaker with an LED ring light, Bluetooth and two wireless microphones. Suits birthdays, karaoke nights and small gatherings.",
            35000m, 70000m, 3, "/images/equipment/mock-jbl-speaker.jpg"),
    };

    /// <param name="password">Password for every demo account. Null uses the public ones from the README, so
    /// only leave it out in Development.</param>
    public static async Task SeedAsync(IServiceProvider serviceProvider, string? password = null)
    {
        if (password is { Length: < 12 })
        {
            throw new InvalidOperationException("Seed:DemoPassword must be at least 12 characters.");
        }

        await using var scope = serviceProvider.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var passwordHasher = new PasswordHasher<User>();

        await EnsureTestRenterAsync(context, passwordHasher, password ?? TestRenterPassword);
        var companies = await EnsureProvidersAsync(context, passwordHasher, password ?? DemoProviderPassword);
        await EnsureEquipmentAsync(context, companies);
    }

    private static async Task EnsureTestRenterAsync(ApplicationDbContext context, PasswordHasher<User> passwordHasher, string password)
    {
        const string email = "renter.test@geargrid.local";
        if (await context.Users.AnyAsync(user => user.Email == email))
        {
            return;
        }

        var renter = new User
        {
            FullName = "Test Renter",
            Email = email,
            PhoneNumber = "+250780000201",
            Role = "Renter"
        };
        renter.PasswordHash = passwordHasher.HashPassword(renter, password);
        context.Users.Add(renter);
        await context.SaveChangesAsync();
    }

    private static async Task<List<Company>> EnsureProvidersAsync(ApplicationDbContext context, PasswordHasher<User> passwordHasher, string password)
    {
        var companies = new List<Company>();
        foreach (var definition in Providers)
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
                user.PasswordHash = passwordHasher.HashPassword(user, password);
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
                    Description = MockCompanyDescription,
                    BusinessPhone = definition.Phone,
                    BusinessEmail = definition.Email,
                    City = definition.City,
                    PhysicalAddress = definition.Address,
                    DefaultTermsAndConditions = MockCompanyTerms,
                    VerificationStatus = "Approved",
                    VerifiedAt = DateTime.UtcNow
                };
                context.Companies.Add(company);
                await context.SaveChangesAsync();
            }
            else if (company.CompanyName != definition.CompanyName || company.DefaultTermsAndConditions != MockCompanyTerms)
            {
                // Keep mock names in step with the definitions above (e.g. the old "[MOCK] …" prefix becomes " M").
                company.CompanyName = definition.CompanyName;
                company.DefaultTermsAndConditions = MockCompanyTerms;
                await context.SaveChangesAsync();
            }

            companies.Add(company);
        }

        return companies;
    }

    private static async Task EnsureEquipmentAsync(ApplicationDbContext context, List<Company> companies)
    {
        var categories = await context.Categories.ToDictionaryAsync(category => category.CategoryName);
        var assetCodes = EquipmentItems.Select(item => item.AssetCode).ToArray();
        var existing = await context.Equipment
            .Where(item => assetCodes.Contains(item.SerialOrAssetCode))
            .ToListAsync();

        foreach (var seed in EquipmentItems)
        {
            var company = companies[seed.Provider];
            var description = seed.Description + MockDescriptionNote;
            var item = existing.FirstOrDefault(candidate =>
                candidate.SerialOrAssetCode == seed.AssetCode && candidate.CompanyId == company.CompanyId);

            if (item is not null)
            {
                item.Name = seed.Name;
                item.Description = description;
                item.ImageUrl = seed.ImageUrl;
                continue;
            }

            // A category an admin renamed or removed only skips that listing; it never blocks startup.
            if (!categories.TryGetValue(seed.Category, out var category))
            {
                continue;
            }

            context.Equipment.Add(new Equipment
            {
                Company = company,
                Category = category,
                Name = seed.Name,
                SerialOrAssetCode = seed.AssetCode,
                Description = description,
                DailyRate = seed.DailyRate,
                SecurityDeposit = seed.SecurityDeposit,
                TotalQuantity = seed.TotalQuantity,
                AvailableQuantity = seed.TotalQuantity,
                Status = "Available",
                ImageUrl = seed.ImageUrl
            });
        }

        await context.SaveChangesAsync();
    }
}
