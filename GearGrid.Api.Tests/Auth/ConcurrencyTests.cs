using System.Net;
using GearGrid.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Api.Tests.Auth;

/// <summary>
/// Requests sent at the same moment: one-time codes must still work only once, and parallel guesses must not get
/// past the attempt limit. These run against SQL Server, where the conditional updates actually race.
/// </summary>
public sealed class ConcurrencyTests : IClassFixture<ApiFactory>
{
    private const int Parallel = 4;

    private readonly ApiFactory _factory;
    private readonly ApiClient _api;

    public ConcurrencyTests(ApiFactory factory)
    {
        _factory = factory;
        _api = new ApiClient(factory);
    }

    [Fact]
    public async Task The_same_recovery_code_sent_in_parallel_signs_in_only_once()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        var tokens = await MfaTokensAsync(provider, Parallel);

        var responses = await Task.WhenAll(tokens.Select(token =>
            _api.PostAsync("/api/auth/mfa/verify", new { recoveryCode = provider.RecoveryCodes[0] }, token)));

        Assert.Equal(1, responses.Count(response => response.StatusCode == HttpStatusCode.OK));
        Assert.All(responses.Where(response => response.StatusCode != HttpStatusCode.OK),
            response => Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode));
    }

    [Fact]
    public async Task The_same_authenticator_code_sent_in_parallel_signs_in_only_once()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();
        var tokens = await MfaTokensAsync(provider, Parallel);
        var code = _api.CodeFor(provider.Secret);

        var responses = await Task.WhenAll(tokens.Select(token => _api.PostAsync("/api/auth/mfa/verify", new { code }, token)));

        Assert.Equal(1, responses.Count(response => response.StatusCode == HttpStatusCode.OK));
    }

    [Fact]
    public async Task Parallel_wrong_codes_get_no_more_guesses_than_the_limit()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();
        var tokens = await MfaTokensAsync(provider, 1);
        var wrong = Enumerable.Range(0, 10).Select(digit => new string((char)('0' + digit), 6))
            .First(candidate => new[] { -30, 0, 30 }.All(offset => _api.CodeFor(provider.Secret, TimeSpan.FromSeconds(offset)) != candidate));

        var responses = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ =>
            _api.PostAsync("/api/auth/mfa/verify", new { code = wrong }, tokens[0])));

        // At most 5 codes were actually checked (each answered "wrong code" or, for the one that locked, 423);
        // every other request was refused without checking its code.
        Assert.InRange(responses.Count(response => response.StatusCode == HttpStatusCode.BadRequest), 0, 5);
        Assert.All(responses.Where(response => response.StatusCode != HttpStatusCode.BadRequest),
            response => Assert.Equal(HttpStatusCode.Locked, response.StatusCode));
        Assert.InRange(_factory.SecurityLog.Entries.Count(entry => entry.EventId == 1004 && entry.Message.Contains($"user {provider.User.UserId} ")), 1, 5);

        var lockoutEnd = await _factory.WithDbAsync(db => db.Users.Where(user => user.UserId == provider.User.UserId)
            .Select(user => user.LockoutEndUtc).SingleAsync());
        Assert.NotNull(lockoutEnd);
    }

    /// <summary>Signs in with the password <paramref name="count"/> times to get separate MFA tokens.</summary>
    private async Task<string[]> MfaTokensAsync(EnrolledUser enrolled, int count)
    {
        var tokens = new string[count];
        for (var i = 0; i < count; i++)
        {
            tokens[i] = (await _api.LoginAsync(enrolled.User)).MfaToken!;
        }

        return tokens;
    }
}
