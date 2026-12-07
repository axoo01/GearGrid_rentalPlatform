using System.Net;
using GearGrid.Api.Tests.Infrastructure;
using GearGrid.DTOs.Auth;
using GearGrid.Services.Auth;
using Microsoft.EntityFrameworkCore;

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
    public async Task Five_wrong_passwords_pause_that_email_from_that_address_without_locking_the_account()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        var wrong = new { email = renter.Email, password = "wrong-password" };

        for (var attempt = 1; attempt <= 4; attempt++)
        {
            await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", wrong), HttpStatusCode.Unauthorized);
        }

        var fifth = await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", wrong), HttpStatusCode.TooManyRequests);
        Assert.Contains("15 minutes", fifth.GetProperty("detail").GetString());

        // Paused from this address: even the right password isn't checked, so guessing can't continue.
        await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", new { email = renter.Email, password = renter.Password }), HttpStatusCode.TooManyRequests);

        // The account itself isn't locked, so the owner can still sign in from their own network.
        var account = await _factory.WithDbAsync(db => db.Users.AsNoTracking().SingleAsync(user => user.UserId == renter.UserId));
        Assert.Null(account.LockoutEndUtc);
        Assert.Equal(0, account.FailedLoginCount);

        _factory.Time.Advance(TimeSpan.FromMinutes(16));
        Assert.Equal(LoginStatus.Authenticated, (await _api.LoginAsync(renter)).Status);
    }

    [Fact]
    public async Task Unknown_emails_are_paused_the_same_way_so_the_answers_do_not_reveal_accounts()
    {
        var unknown = new { email = $"nobody.{Guid.NewGuid():N}@tests.local", password = "wrong-password" };

        for (var attempt = 1; attempt <= 4; attempt++)
        {
            await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", unknown), HttpStatusCode.Unauthorized);
        }

        await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/login", unknown), HttpStatusCode.TooManyRequests);
    }

    [Fact]
    public async Task A_locked_account_says_so_only_after_the_right_password()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        await LockWithWrongCodesAsync(provider);

        // Someone without the password can't tell the account is locked.
        await ApiClient.ProblemAsync(
            await _api.PostAsync("/api/auth/login", new { email = provider.User.Email, password = "wrong-password" }), HttpStatusCode.Unauthorized);

        var rightPassword = await ApiClient.ProblemAsync(
            await _api.PostAsync("/api/auth/login", new { email = provider.User.Email, password = provider.User.Password }), HttpStatusCode.Locked);
        Assert.Contains("Try again in", rightPassword.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Wrong_codes_when_replacing_recovery_codes_count_towards_the_lockout()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();
        var wrong = WrongCode(provider);

        for (var attempt = 1; attempt <= 4; attempt++)
        {
            await ApiClient.ProblemAsync(
                await _api.PostAsync("/api/auth/mfa/recovery-codes", new { code = wrong }, provider.SessionToken), HttpStatusCode.BadRequest);
        }

        await ApiClient.ProblemAsync(
            await _api.PostAsync("/api/auth/mfa/recovery-codes", new { code = wrong }, provider.SessionToken), HttpStatusCode.Locked);
        await ApiClient.ProblemAsync(
            await _api.PostAsync("/api/auth/mfa/recovery-codes", new { code = _api.CodeFor(provider.Secret) }, provider.SessionToken), HttpStatusCode.Locked);
    }

    [Fact]
    public async Task Wrong_passwords_when_turning_mfa_off_count_towards_the_lockout()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        var session = (await _api.LoginAsync(renter)).Auth!.Token;
        var setup = await ApiClient.ReadAsync<MfaSetupResponse>(await _api.PostAsync("/api/auth/mfa/setup", token: session), HttpStatusCode.OK);
        var enabled = await ApiClient.ReadAsync<MfaEnabledResponse>(
            await _api.PostAsync("/api/auth/mfa/enable", new { code = _api.CodeFor(setup.ManualEntryKey) }, session), HttpStatusCode.OK);
        _api.NextCodeWindow();

        for (var attempt = 1; attempt <= 4; attempt++)
        {
            var response = await _api.PostAsync("/api/auth/mfa/disable",
                new { password = "wrong-password", code = _api.CodeFor(setup.ManualEntryKey) }, enabled.Auth.Token);
            var problem = await ApiClient.ProblemAsync(response, HttpStatusCode.BadRequest);
            Assert.True(problem.GetProperty("errors").TryGetProperty("password", out _));
        }

        await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/mfa/disable",
            new { password = "wrong-password", code = _api.CodeFor(setup.ManualEntryKey) }, enabled.Auth.Token), HttpStatusCode.Locked);
    }

    private async Task LockWithWrongCodesAsync(EnrolledUser enrolled)
    {
        _api.NextCodeWindow();
        var login = await _api.LoginAsync(enrolled.User);
        for (var attempt = 1; attempt <= 5; attempt++)
        {
            await _api.PostAsync("/api/auth/mfa/verify", new { code = WrongCode(enrolled) }, login.MfaToken);
        }
    }

    /// <summary>A well-formed code that isn't valid in the current window or either neighbour.</summary>
    private string WrongCode(EnrolledUser enrolled)
    {
        var valid = new[] { -30, 0, 30 }.Select(seconds => _api.CodeFor(enrolled.Secret, TimeSpan.FromSeconds(seconds))).ToHashSet();
        return Enumerable.Range(0, 10).Select(digit => new string((char)('0' + digit), 6)).First(code => !valid.Contains(code));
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
