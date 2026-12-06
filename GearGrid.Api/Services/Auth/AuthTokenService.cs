using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using GearGrid.DTOs.Auth;
using GearGrid.Models;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace GearGrid.Services.Auth;

/// <summary>
/// Issues the two kinds of JWT the API uses:
/// <list type="bullet">
/// <item>Session tokens (audience Jwt:Audience) that every normal endpoint accepts.</item>
/// <item>Short MFA tokens (audience Jwt:MfaAudience) that only the MFA endpoints accept: after a correct
/// password they let the user enter a code, or let an Admin/Provider set up MFA. Normal endpoints reject
/// them because the audience doesn't match.</item>
/// </list>
/// Both carry the user's security stamp; tokens with an old stamp are rejected (see Program.cs).
/// </summary>
public sealed class AuthTokenService
{
    private readonly IConfiguration _configuration;
    private readonly TimeProvider _time;
    private readonly AuthSecurityOptions _options;

    public AuthTokenService(IConfiguration configuration, TimeProvider time, IOptions<AuthSecurityOptions> options)
    {
        _configuration = configuration;
        _time = time;
        _options = options.Value;
    }

    public AuthResponse CreateSession(User user, string authMethod)
    {
        var minutes = _configuration.GetValue<int>("Jwt:ExpireMinutes");
        if (minutes <= 0)
        {
            throw new InvalidOperationException("Jwt:ExpireMinutes must be greater than zero.");
        }

        var expiresAt = _time.GetUtcNow().UtcDateTime.AddMinutes(minutes);
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.UserId.ToString()),
            new Claim(ClaimTypes.Name, user.FullName),
            new Claim(ClaimTypes.Email, user.Email),
            new Claim(ClaimTypes.Role, user.Role),
            new Claim(AuthConstants.SecurityStampClaim, user.SecurityStamp),
            new Claim(AuthConstants.AuthMethodClaim, authMethod)
        };

        return new AuthResponse
        {
            Token = Write(claims, Required("Jwt:Audience"), expiresAt),
            UserId = user.UserId,
            FullName = user.FullName,
            Email = user.Email,
            Role = user.Role,
            ExpiresAt = expiresAt,
            TwoFactorEnabled = user.TwoFactorEnabled
        };
    }

    public LoginResponse Authenticated(User user, string authMethod) => new()
    {
        Status = LoginStatus.Authenticated,
        Auth = CreateSession(user, authMethod)
    };

    /// <summary>Password was right and MFA is on: the user must now enter a code.</summary>
    public LoginResponse MfaRequired(User user) => MfaStep(user, LoginStatus.MfaRequired, AuthConstants.LoginPurpose, _options.MfaLoginTokenMinutes);

    /// <summary>Password was right but this role must use MFA and hasn't set it up yet.</summary>
    public LoginResponse MfaSetupRequired(User user) => MfaStep(user, LoginStatus.MfaSetupRequired, AuthConstants.SetupPurpose, _options.MfaSetupTokenMinutes);

    private LoginResponse MfaStep(User user, string status, string purpose, int minutes)
    {
        var expiresAt = _time.GetUtcNow().UtcDateTime.AddMinutes(minutes);
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.UserId.ToString()),
            new Claim(AuthConstants.SecurityStampClaim, user.SecurityStamp),
            new Claim(AuthConstants.MfaPurposeClaim, purpose)
        };

        return new LoginResponse
        {
            Status = status,
            MfaToken = Write(claims, MfaAudience(_configuration), expiresAt),
            MfaTokenExpiresAt = expiresAt
        };
    }

    public static string MfaAudience(IConfiguration configuration) =>
        configuration["Jwt:MfaAudience"] ?? "GearGrid.Mfa";

    private string Write(IEnumerable<Claim> claims, string audience, DateTime expiresAt)
    {
        var credentials = new SigningCredentials(
            new SymmetricSecurityKey(Encoding.UTF8.GetBytes(Required("Jwt:Key"))),
            SecurityAlgorithms.HmacSha256);
        var now = _time.GetUtcNow().UtcDateTime;
        var token = new JwtSecurityToken(Required("Jwt:Issuer"), audience, claims, notBefore: now, expires: expiresAt, signingCredentials: credentials);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    private string Required(string key) =>
        _configuration[key] ?? throw new InvalidOperationException($"Configure {key}.");
}
