using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GearGrid.Services.Auth;

/// <summary>
/// Extra checks after a JWT's signature, issuer, audience and lifetime are valid. Costs one small query per
/// request, which is what makes "sign out other sessions" and admin MFA resets take effect immediately.
/// </summary>
public static class SessionValidation
{
    /// <summary>
    /// Session tokens: the security stamp must still match, and roles that require MFA must have signed in
    /// with it. Tokens issued before MFA existed have no stamp and are rejected, so users sign in again.
    /// </summary>
    public static async Task ValidateSessionAsync(TokenValidatedContext context)
    {
        var services = context.HttpContext.RequestServices;
        var user = await LoadMatchingUserAsync(context);
        if (user is null)
        {
            services.GetRequiredService<SecurityEvents>().SessionRejected("signed out or security settings changed");
            context.Fail("This session has ended. Sign in again.");
            return;
        }

        var options = services.GetRequiredService<IOptions<AuthSecurityOptions>>().Value;
        var method = context.Principal?.FindFirstValue(AuthConstants.AuthMethodClaim);
        if (options.IsMfaRequired(user.Role) && method != AuthConstants.MfaMethod)
        {
            services.GetRequiredService<SecurityEvents>().SessionRejected($"{user.Role} session without two-step verification");
            context.Fail("This account must sign in with two-step verification.");
        }
    }

    /// <summary>MFA tokens: the stamp must still match (e.g. an admin reset in between invalidates them).</summary>
    public static async Task ValidateMfaPendingAsync(TokenValidatedContext context)
    {
        var purpose = context.Principal?.FindFirstValue(AuthConstants.MfaPurposeClaim);
        if (purpose is not (AuthConstants.LoginPurpose or AuthConstants.SetupPurpose)
            || await LoadMatchingUserAsync(context) is null)
        {
            context.Fail("Sign in with your password again.");
        }
    }

    private static async Task<UserSnapshot?> LoadMatchingUserAsync(TokenValidatedContext context)
    {
        var principal = context.Principal;
        var stamp = principal?.FindFirstValue(AuthConstants.SecurityStampClaim);
        if (!int.TryParse(principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var userId) || string.IsNullOrEmpty(stamp))
        {
            return null;
        }

        var db = context.HttpContext.RequestServices.GetRequiredService<ApplicationDbContext>();
        var user = await db.Users
            .AsNoTracking()
            .Where(candidate => candidate.UserId == userId)
            .Select(candidate => new UserSnapshot(candidate.SecurityStamp, candidate.Role))
            .SingleOrDefaultAsync(context.HttpContext.RequestAborted);

        return user is not null && user.SecurityStamp == stamp ? user : null;
    }

    private sealed record UserSnapshot(string SecurityStamp, string Role);
}

/// <summary>Sign-in security changes shared by the account and admin endpoints.</summary>
public static class UserSecurity
{
    public static string NewStamp() => Guid.NewGuid().ToString("N");

    /// <summary>Turns MFA off and signs the user out everywhere. Remove their recovery codes separately.</summary>
    public static void ClearMfa(User user)
    {
        user.TwoFactorEnabled = false;
        user.TotpSecretProtected = null;
        user.TotpLastUsedTimeStep = null;
        user.SecurityStamp = NewStamp();
    }
}
