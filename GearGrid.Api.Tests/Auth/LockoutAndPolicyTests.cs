using System.Net;
using GearGrid.Api.Tests.Infrastructure;
using GearGrid.DTOs.Auth;
using GearGrid.Services.Auth;

namespace GearGrid.Api.Tests.Auth;

/// <summary>Brute-force protection and password rules.</summary>
public sealed class LockoutAndPolicyTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;
    private readonly ApiClient _api;

    public LockoutAndPolicyTests(ApiFactory factory)
    {
        _factory = factory;
        _api = new ApiClient(factory);
    }

    [Fact]
    public async Task Five_wrong_passwords_lock_the_account_for_fifteen_minutes()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        var wrong = new { email = renter.Email, password = "wrong-password" };

        for (var attempt = 1; attempt <= 4; attempt++)
        {
            await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", wrong), HttpStatusCode.Unauthorized);
        }

        var fifth = await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", wrong), HttpStatusCode.Locked);
        Assert.Contains("15 minutes", fifth.GetProperty("detail").GetString());

        // Even the right password is refused while locked.
        await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", new { email = renter.Email, password = renter.Password }), HttpStatusCode.Locked);

        _factory.Time.Advance(TimeSpan.FromMinutes(16));
        Assert.Equal(LoginStatus.Authenticated, (await _api.LoginAsync(renter)).Status);
    }

    [Fact]
    public async Task Wrong_mfa_codes_count_towards_the_same_lockout()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();
        var wrong = _api.CodeFor(provider.Secret) == "000000" ? "111111" : "000000";

        var login = await _api.LoginAsync(provider.User);
        for (var attempt = 1; attempt <= 4; attempt++)
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await _api.PostAsync("/api/auth/mfa/verify", new { code = wrong }, login.MfaToken)).StatusCode);
        }

        await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/mfa/verify", new { code = wrong }, login.MfaToken), HttpStatusCode.Locked);

        // Locked: the correct code is refused too.
        Assert.Equal(HttpStatusCode.Locked,
            (await _api.PostAsync("/api/auth/mfa/verify", new { code = _api.CodeFor(provider.Secret) }, login.MfaToken)).StatusCode);
    }

    [Fact]
    public async Task A_correct_sign_in_resets_the_failure_count()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        var wrong = new { email = renter.Email, password = "wrong-password" };

        for (var attempt = 1; attempt <= 4; attempt++)
        {
            await _api.PostAsync("/api/auth/login", wrong);
        }

        Assert.Equal(LoginStatus.Authenticated, (await _api.LoginAsync(renter)).Status);
        await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", wrong), HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Unknown_email_and_wrong_password_give_the_same_answer()
    {
        var renter = await _factory.CreateUserAsync("Renter");

        var unknown = await ApiClient.ProblemAsync(
            await _api.PostAsync("/api/auth/login", new { email = "nobody@tests.local", password = "whatever-1" }), HttpStatusCode.Unauthorized);
        var wrong = await ApiClient.ProblemAsync(
            await _api.PostAsync("/api/auth/login", new { email = renter.Email, password = "whatever-1" }), HttpStatusCode.Unauthorized);

        Assert.Equal(unknown.GetProperty("detail").GetString(), wrong.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Passwords_need_at_least_eight_characters()
    {
        var response = await _api.PostAsync("/api/auth/register", new
        {
            fullName = "Short Password",
            email = $"short.{Guid.NewGuid():N}@tests.local",
            phoneNumber = "0788000000",
            password = "Abc12!x",
            role = "Renter"
        });

        var problem = await ApiClient.ProblemAsync(response, HttpStatusCode.BadRequest);
        Assert.True(problem.GetProperty("errors").TryGetProperty("password", out _));
    }

    [Theory]
    [InlineData("123456", "123456")]
    [InlineData(" 123 456 ", "123456")]
    [InlineData("123-456", "123456")]
    [InlineData("12345", null)]
    [InlineData("1234567", null)]
    [InlineData("12a456", null)]
    [InlineData("", null)]
    public void Authenticator_codes_are_normalized(string input, string? expected) =>
        Assert.Equal(expected, TotpService.NormalizeCode(input));

    [Theory]
    [InlineData("K7PQ2-XM4DT", "K7PQ2XM4DT")]
    [InlineData("k7pq2 xm4dt", "K7PQ2XM4DT")]
    [InlineData("K7PQ2", null)]
    [InlineData(null, null)]
    public void Recovery_codes_are_normalized(string? input, string? expected) =>
        Assert.Equal(expected, RecoveryCodeService.Normalize(input));
}

/// <summary>The auth endpoints are rate limited per client IP.</summary>
public sealed class RateLimitTests : IClassFixture<ThrottledApiFactory>
{
    private readonly ApiClient _api;

    public RateLimitTests(ThrottledApiFactory factory) => _api = new ApiClient(factory);

    [Fact]
    public async Task Too_many_auth_requests_in_a_minute_get_429()
    {
        var attempt = new { email = "nobody@tests.local", password = "whatever-1" };
        for (var i = 0; i < 3; i++)
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await _api.PostAsync("/api/auth/login", attempt)).StatusCode);
        }

        var problem = await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", attempt), HttpStatusCode.TooManyRequests);
        Assert.Equal(429, problem.GetProperty("status").GetInt32());
    }
}
