using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Time.Testing;

namespace GearGrid.Api.Tests.Infrastructure;

/// <summary>
/// Hosts the real API in memory against a throwaway SQL Server database (created by the API's own migrations,
/// dropped afterwards). SQL Server rather than an in-memory fake, because the API relies on SQL Server behaviour
/// such as unique-index errors and bulk updates.
///
/// Connection: set GEARGRID_TEST_SQL to a connection string containing "{db}" (CI does this); locally it falls back
/// to .\SQLEXPRESS with Windows authentication.
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string AdminPassword = "Test-Admin-Password-1";

    /// <summary>The JWT signing key the test host uses (not a real secret).</summary>
    public const string JwtKey = "integration-tests-signing-key-not-a-real-secret-0123456789";

    private readonly string _databaseName = $"GearGridTests_{Guid.NewGuid():N}";

    /// <summary>The Data Protection key ring for this run (required outside Development), deleted afterwards.</summary>
    protected string KeysPath { get; } = Path.Combine(Path.GetTempPath(), "geargrid-tests", $"keys-{Guid.NewGuid():N}");

    /// <summary>The API's clock. Tests move it to step through authenticator codes and lockouts.</summary>
    public FakeTimeProvider Time { get; } = new(DateTimeOffset.UtcNow);

    /// <summary>Requests per minute allowed on the auth endpoints; high so tests aren't throttled.</summary>
    protected virtual int AuthRequestsPerMinute => 10_000;

    public string ConnectionString
    {
        get
        {
            var template = Environment.GetEnvironmentVariable("GEARGRID_TEST_SQL");
            return string.IsNullOrWhiteSpace(template)
                ? $"Server=.\\SQLEXPRESS;Database={_databaseName};Trusted_Connection=True;TrustServerCertificate=True;"
                : template.Replace("{db}", _databaseName);
        }
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:DefaultConnection", ConnectionString);
        builder.UseSetting("Jwt:Key", JwtKey);
        builder.UseSetting("Seed:AdminPassword", AdminPassword);
        builder.UseSetting("AuthSecurity:AuthRequestsPerMinute", AuthRequestsPerMinute.ToString());
        builder.UseSetting("Cors:AllowedOrigins:0", AllowedOrigin);
        builder.UseSetting("DataProtection:KeysPath", KeysPath);

        builder.ConfigureLogging(logging => logging.AddProvider(SecurityLog));
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(Time);
        });
    }

    public const string AllowedOrigin = "http://localhost:4200";

    /// <summary>Everything written to the "GearGrid.Security" log category during the tests.</summary>
    public SecurityLogCapture SecurityLog { get; } = new();

    public Task InitializeAsync()
    {
        // Creating the client starts the host, which runs migrations and seeding.
        _ = CreateClient();
        return Task.CompletedTask;
    }

    async Task IAsyncLifetime.DisposeAsync()
    {
        await using (var scope = Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<ApplicationDbContext>().Database.EnsureDeletedAsync();
        }

        await DisposeAsync();
        if (Directory.Exists(KeysPath))
        {
            Directory.Delete(KeysPath, recursive: true);
        }
    }

    /// <summary>Adds a user straight to the database (the only way to create extra admins).</summary>
    public async Task<TestUser> CreateUserAsync(string role, string? password = null)
    {
        password ??= "Correct-Horse-1";
        var email = $"{role.ToLowerInvariant()}.{Guid.NewGuid():N}@tests.local";
        var user = new User { FullName = $"Test {role}", Email = email, PhoneNumber = "0780000000", Role = role };
        user.PasswordHash = new PasswordHasher<User>().HashPassword(user, password);

        await using var scope = Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return new TestUser(user.UserId, email, password, role);
    }

    public async Task<T> WithDbAsync<T>(Func<ApplicationDbContext, Task<T>> work)
    {
        await using var scope = Services.CreateAsyncScope();
        return await work(scope.ServiceProvider.GetRequiredService<ApplicationDbContext>());
    }

    public async Task<TResult> WithServiceAsync<TService, TResult>(Func<TService, IServiceProvider, Task<TResult>> work)
        where TService : notnull
    {
        await using var scope = Services.CreateAsyncScope();
        return await work(scope.ServiceProvider.GetRequiredService<TService>(), scope.ServiceProvider);
    }
}

/// <summary>A factory that allows only 3 auth requests per minute, for the rate-limit test.</summary>
public sealed class ThrottledApiFactory : ApiFactory
{
    protected override int AuthRequestsPerMinute => 3;
}

public sealed record TestUser(int UserId, string Email, string Password, string Role);
