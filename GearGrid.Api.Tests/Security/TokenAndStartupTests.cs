using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Security.Claims;
using System.Text;
using GearGrid.Api.Tests.Infrastructure;
using GearGrid.Services.Auth;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace GearGrid.Api.Tests.Security;

/// <summary>Token checks, startup safety checks and log hygiene.</summary>
public sealed class TokenAndStartupTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;
    private readonly ApiClient _api;

    public TokenAndStartupTests(ApiFactory factory)
    {
        _factory = factory;
        _api = new ApiClient(factory);
    }

    [Fact]
    public async Task A_correctly_signed_token_without_an_expiry_is_rejected()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        var stamp = await _factory.WithDbAsync(db => db.Users.Where(user => user.UserId == renter.UserId)
            .Select(user => user.SecurityStamp).SingleAsync());

        // The same token with an expiry works, so only the missing expiry is being tested.
        var withExpiry = SessionToken(renter.UserId, stamp, _factory.Time.GetUtcNow().UtcDateTime.AddMinutes(10));
        Assert.Equal(HttpStatusCode.OK, (await _api.GetAsync("/api/auth/me", withExpiry)).StatusCode);

        var withoutExpiry = SessionToken(renter.UserId, stamp, expires: null);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.GetAsync("/api/auth/me", withoutExpiry)).StatusCode);
    }

    [Fact]
    public void Outside_development_the_api_will_not_start_without_a_persistent_key_store()
    {
        using var factory = new NoKeyStoreApiFactory();

        var error = Assert.ThrowsAny<Exception>(() => factory.CreateClient());
        Assert.Contains("DataProtection:KeysPath", error.ToString());
    }

    [Theory]
    [InlineData("photo.jpg", "photo.jpg")]
    [InlineData("evil.jpg\r\nSecurity: admin 1 signed in", "evil.jpg??Security: admin 1 signed in")]
    [InlineData("tab\there", "tab?here")]
    public void Text_from_the_client_cannot_add_lines_to_the_log(string input, string expected) =>
        Assert.Equal(expected, SecurityEvents.Clean(input));

    [Fact]
    public void Unicode_line_separators_are_replaced_too() =>
        Assert.Equal("line?separator", SecurityEvents.Clean("line" + (char)0x2028 + "separator"));

    [Fact]
    public void Very_long_text_from_the_client_is_shortened_in_the_log() =>
        Assert.Equal(203, SecurityEvents.Clean(new string('a', 5000)).Length);

    private static string SessionToken(int userId, string stamp, DateTime? expires)
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, userId.ToString()),
            new Claim(ClaimTypes.Role, "Renter"),
            new Claim(AuthConstants.SecurityStampClaim, stamp),
            new Claim(AuthConstants.AuthMethodClaim, AuthConstants.PasswordMethod)
        };
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(ApiFactory.JwtKey));
        var token = new JwtSecurityToken("GearGrid.Api", "GearGrid.Client", claims, notBefore: null, expires: expires,
            signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    /// <summary>A Staging host with no DataProtection:KeysPath.</summary>
    private sealed class NoKeyStoreApiFactory : ApiFactory
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);
            builder.UseEnvironment("Staging");
            builder.UseSetting("DataProtection:KeysPath", "");
        }
    }
}
