using System.Net;
using System.Text.Json;
using GearGrid.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.Hosting;

namespace GearGrid.Api.Tests.Hosting;

/// <summary>An API set up like the hosted demo: the Angular build in wwwroot, and demo data with a private password.</summary>
public sealed class HostedApiFactory : ApiFactory
{
    public const string DemoPassword = "Private-Demo-Password-1";

    private readonly string _webRoot = Path.Combine(Path.GetTempPath(), $"geargrid-webroot-{Guid.NewGuid():N}");

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        Directory.CreateDirectory(_webRoot);
        File.WriteAllText(Path.Combine(_webRoot, "index.html"), "<!doctype html><app-root></app-root>");
        File.WriteAllText(Path.Combine(_webRoot, "main.js"), "// app");

        base.ConfigureWebHost(builder);
        builder.UseWebRoot(_webRoot);
        builder.UseSetting("Seed:DemoPassword", DemoPassword);
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing && Directory.Exists(_webRoot))
        {
            Directory.Delete(_webRoot, recursive: true);
        }
    }
}

public sealed class HostedClientTests : IClassFixture<HostedApiFactory>
{
    private readonly HostedApiFactory _factory;
    private readonly ApiClient _api;

    public HostedClientTests(HostedApiFactory factory)
    {
        _factory = factory;
        _api = new ApiClient(factory);
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/browse")]
    [InlineData("/bookings/5")]
    [InlineData("/provider/equipment/3/edit")]
    public async Task Opening_or_refreshing_a_page_returns_the_angular_app(string path)
    {
        var response = await _api.GetAsync(path);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType!.MediaType);
        Assert.Contains("<app-root>", await response.Content.ReadAsStringAsync());
        Assert.True(response.Headers.CacheControl!.NoCache);

        // The page may run this site's scripts, but no inline or foreign ones.
        var policy = response.Headers.GetValues("Content-Security-Policy").Single();
        Assert.Contains("script-src 'self';", policy);
        Assert.Contains("frame-ancestors 'none'", policy);
    }

    [Theory]
    [InlineData("/api/nothing-here")]
    [InlineData("/images/equipment/missing")]
    [InlineData("/missing.js")]
    public async Task Wrong_api_image_and_file_addresses_are_still_404(string path)
    {
        await ApiClient.ProblemAsync(await _api.GetAsync(path), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Real_files_and_the_api_still_work()
    {
        Assert.Equal("// app", await (await _api.GetAsync("/main.js")).Content.ReadAsStringAsync());

        var categories = await _api.GetAsync("/api/equipment/categories");
        Assert.Equal("application/json", categories.Content.Headers.ContentType!.MediaType);
        Assert.StartsWith("default-src 'none'", categories.Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task The_hosted_demo_has_listings_and_accepts_only_the_private_password()
    {
        var catalog = await ApiClient.ReadAsync<JsonElement>(await _api.GetAsync("/api/equipment"), HttpStatusCode.OK);
        Assert.Equal(6, catalog.GetProperty("totalCount").GetInt32());

        foreach (var (email, publicPassword) in new[]
                 {
                     ("renter.test@geargrid.local", "Renter@123"),
                     ("demo.events@geargrid.local", "DemoProvider@123")
                 })
        {
            var rejected = await _api.PostAsync("/api/auth/login", new { email, password = publicPassword });
            Assert.Equal(HttpStatusCode.Unauthorized, rejected.StatusCode);

            var accepted = await _api.PostAsync("/api/auth/login", new { email, password = HostedApiFactory.DemoPassword });
            Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        }
    }
}

/// <summary>Without Seed:DemoPassword a hosted API gets no demo accounts or listings.</summary>
public sealed class NoDemoDataTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Demo_data_is_opt_in()
    {
        var catalog = await ApiClient.ReadAsync<JsonElement>(await new ApiClient(factory).GetAsync("/api/equipment"), HttpStatusCode.OK);
        Assert.Equal(0, catalog.GetProperty("totalCount").GetInt32());
    }
}
