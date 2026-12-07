using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using GearGrid.Api.Tests.Infrastructure;
using GearGrid.DTOs.Auth;
using GearGrid.Models;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace GearGrid.Api.Tests.Security;

/// <summary>Production-risk defaults: browser security headers, CORS, upload checks, audit trail, session length.</summary>
public sealed class HardeningTests : IClassFixture<ApiFactory>
{
    private static readonly byte[] TinyPng = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");

    private readonly ApiFactory _factory;
    private readonly ApiClient _api;

    public HardeningTests(ApiFactory factory)
    {
        _factory = factory;
        _api = new ApiClient(factory);
    }

    [Fact]
    public async Task Every_response_has_security_headers_and_no_server_banner()
    {
        var response = await _api.GetAsync("/api/equipment/categories");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", response.Headers.GetValues("X-Frame-Options").Single());
        Assert.Equal("no-referrer", response.Headers.GetValues("Referrer-Policy").Single());
        Assert.StartsWith("default-src 'none'", response.Headers.GetValues("Content-Security-Policy").Single());
        Assert.False(response.Headers.Contains("Server"));
    }

    [Fact]
    public async Task Error_responses_have_security_headers_too()
    {
        var response = await _api.GetAsync("/api/auth/me");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
    }

    [Theory]
    [InlineData(ApiFactory.AllowedOrigin, true)]
    [InlineData("https://evil.example", false)]
    [InlineData("http://localhost:4201", false)]
    public async Task Only_the_configured_frontend_origin_may_call_the_api_from_a_browser(string origin, bool allowed)
    {
        using var request = new HttpRequestMessage(HttpMethod.Options, "/api/auth/login");
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "content-type");

        var response = await _factory.CreateClient().SendAsync(request);

        Assert.Equal(allowed, response.Headers.TryGetValues("Access-Control-Allow-Origin", out var values) && values.Single() == origin);
        Assert.False(response.Headers.Contains("Access-Control-Allow-Credentials"));
    }

    [Fact]
    public async Task A_file_renamed_to_jpg_is_rejected()
    {
        var provider = await ApprovedProviderAsync();
        var fakeImage = "<script>alert('not an image')</script>"u8.ToArray();

        var response = await UploadEquipmentAsync(provider.SessionToken, fakeImage, "photo.jpg");

        var problem = await ApiClient.ProblemAsync(response, HttpStatusCode.BadRequest);
        Assert.Contains("isn't a JPG, PNG or WebP", problem.GetProperty("errors").GetProperty("image")[0].GetString());
        Assert.Contains(_factory.SecurityLog.Entries, entry => entry.EventId == 1030 && entry.Message.Contains("photo.jpg"));
    }

    [Fact]
    public async Task A_real_image_is_saved_with_the_extension_of_its_content()
    {
        var provider = await ApprovedProviderAsync();

        var response = await UploadEquipmentAsync(provider.SessionToken, TinyPng, "holiday.jpg");

        var created = await ApiClient.ReadAsync<System.Text.Json.JsonElement>(response, HttpStatusCode.Created);
        var imageUrl = created.GetProperty("imageUrl").GetString()!;
        Assert.EndsWith(".png", imageUrl);

        // Clean up the file the test wrote into the API's wwwroot.
        var webRoot = _factory.Services.GetRequiredService<IWebHostEnvironment>().WebRootPath;
        File.Delete(Path.Combine(webRoot, "images", "equipment", Path.GetFileName(imageUrl)));
    }

    [Fact]
    public async Task Sign_in_failures_pauses_and_denied_access_are_in_the_security_log()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        for (var attempt = 0; attempt < 5; attempt++)
        {
            await _api.PostAsync("/api/auth/login", new { email = renter.Email, password = "wrong-password" });
        }

        var renterLog = _factory.SecurityLog.Entries.Where(entry => entry.Message.Contains($"user {renter.UserId} ")).ToList();
        Assert.Equal(5, renterLog.Count(entry => entry.EventId == 1003)); // wrong password
        Assert.Contains(renterLog, entry => entry.EventId == 1007);       // password attempts paused

        // A signed-in renter trying an admin endpoint: 403 and logged.
        var other = await _factory.CreateUserAsync("Renter");
        var token = (await _api.LoginAsync(other)).Auth!.Token;
        Assert.Equal(HttpStatusCode.Forbidden, (await _api.GetAsync("/api/admin/stats", token)).StatusCode);
        Assert.Contains(_factory.SecurityLog.Entries, entry => entry.EventId == 1021 && entry.Message.Contains("/api/admin/stats"));

        // Nothing secret ends up in the log.
        Assert.DoesNotContain(_factory.SecurityLog.Entries, entry => entry.Message.Contains("wrong-password") || entry.Message.Contains(token));
    }

    [Fact]
    public async Task Security_events_are_saved_to_the_database_with_the_user_and_address()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        await _api.PostAsync("/api/auth/login", new { email = renter.Email, password = "wrong-password" });
        await _api.LoginAsync(renter);

        // Saved in the background, so wait briefly for both entries.
        var saved = new List<SecurityAuditLog>();
        for (var wait = 0; wait < 50 && saved.Count < 2; wait++)
        {
            await Task.Delay(100);
            saved = await _factory.WithDbAsync(db => db.SecurityAuditLogs.AsNoTracking()
                .Where(entry => entry.UserId == renter.UserId).OrderBy(entry => entry.SecurityAuditLogId).ToListAsync());
        }

        Assert.Collection(saved,
            wrong =>
            {
                Assert.Equal(1003, wrong.EventId);
                Assert.Equal("WrongPassword", wrong.EventName);
                Assert.Equal("Warning", wrong.Level);
                Assert.Contains($"wrong password for user {renter.UserId}", wrong.Message);
            },
            signedIn =>
            {
                Assert.Equal(1001, signedIn.EventId);
                Assert.Equal("SignedIn", signedIn.EventName);
                Assert.Equal("Information", signedIn.Level);
            });
        Assert.DoesNotContain(saved, entry => entry.Message.Contains("wrong-password") || entry.Message.Contains(renter.Password));
    }

    [Fact]
    public async Task Sessions_last_two_hours()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        var session = (await _api.LoginAsync(renter)).Auth!;

        var lifetime = session.ExpiresAt - _factory.Time.GetUtcNow().UtcDateTime;
        Assert.InRange(lifetime.TotalMinutes, 119, 121);
    }

    private async Task<EnrolledUser> ApprovedProviderAsync()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        await _factory.WithDbAsync(async db =>
        {
            db.Companies.Add(new Company
            {
                OwnerUserId = provider.User.UserId,
                CompanyName = $"Test Co {provider.User.UserId}",
                RegistrationNumber = $"REG-{provider.User.UserId}",
                Description = "Test company",
                BusinessPhone = "0780000000",
                BusinessEmail = provider.User.Email,
                City = "Kigali",
                PhysicalAddress = "KN 1 Rd",
                DefaultTermsAndConditions = "Return on time.",
                VerificationStatus = "Approved"
            });
            return await db.SaveChangesAsync();
        });
        return provider;
    }

    private async Task<HttpResponseMessage> UploadEquipmentAsync(string token, byte[] fileBytes, string fileName)
    {
        var categoryId = await _factory.WithDbAsync(db => db.Categories.Select(category => category.CategoryId).FirstAsync());
        using var form = new MultipartFormDataContent
        {
            { new StringContent(categoryId.ToString()), "categoryId" },
            { new StringContent("Test speaker"), "name" },
            { new StringContent($"TEST-{Guid.NewGuid():N}"[..20]), "serialOrAssetCode" },
            { new StringContent("A speaker for tests."), "description" },
            { new StringContent("1000"), "dailyRate" },
            { new StringContent("0"), "securityDeposit" },
            { new StringContent("1"), "totalQuantity" }
        };
        var file = new ByteArrayContent(fileBytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        form.Add(file, "image", fileName);

        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/provider/equipment") { Content = form };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await _factory.CreateClient().SendAsync(request);
    }
}
