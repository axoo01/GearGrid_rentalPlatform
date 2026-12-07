namespace GearGrid.Services.Auth;

/// <summary>Sign-in security settings, bound from the "AuthSecurity" configuration section.</summary>
public sealed class AuthSecurityOptions
{
    public const string SectionName = "AuthSecurity";

    /// <summary>Used when MfaRequiredRoles isn't configured.</summary>
    public static readonly IReadOnlyList<string> DefaultMfaRequiredRoles = ["Admin", "Provider"];

    /// <summary>
    /// Roles that must use authenticator-app MFA; renters may turn it on themselves. Empty means
    /// <see cref="DefaultMfaRequiredRoles"/>. It starts empty because configuration binding adds to an array
    /// instead of replacing it, so a non-empty default could never be narrowed from settings.
    /// </summary>
    public string[] MfaRequiredRoles { get; set; } = [];

    /// <summary>
    /// Failed attempts in a row before a pause. Wrong passwords pause that email for that client IP only
    /// (see PasswordThrottle); wrong MFA codes lock the account itself (see LoginGuard).
    /// </summary>
    public int MaxFailedAttempts { get; set; } = 5;

    /// <summary>How long a password pause or an MFA lockout lasts.</summary>
    public int LockoutMinutes { get; set; } = 15;

    /// <summary>Lifetime of the token that only allows entering the MFA code after a correct password.</summary>
    public int MfaLoginTokenMinutes { get; set; } = 5;

    /// <summary>Lifetime of the token that only allows setting up MFA (Admin/Provider without MFA yet).</summary>
    public int MfaSetupTokenMinutes { get; set; } = 10;

    public int RecoveryCodeCount { get; set; } = 10;

    /// <summary>Requests per minute, per client IP, to register, log in and enter MFA codes.</summary>
    public int AuthRequestsPerMinute { get; set; } = 10;

    public bool IsMfaRequired(string role) =>
        (MfaRequiredRoles.Length > 0 ? MfaRequiredRoles : DefaultMfaRequiredRoles).Contains(role, StringComparer.OrdinalIgnoreCase);
}

/// <summary>Names shared by token creation and token validation.</summary>
public static class AuthConstants
{
    /// <summary>Authentication scheme for short-lived MFA tokens (a different audience from normal JWTs).</summary>
    public const string MfaPendingScheme = "MfaPending";

    /// <summary>Normal endpoints accept only full sessions; MFA setup also accepts the setup token.</summary>
    public const string SessionOrMfaSetupSchemes = "Bearer," + MfaPendingScheme;

    public const string AuthRateLimitPolicy = "auth";

    public const string SecurityStampClaim = "sstamp";
    public const string AuthMethodClaim = "auth_method";
    public const string MfaPurposeClaim = "mfa_purpose";

    /// <summary>Signed in with password only (renters without MFA).</summary>
    public const string PasswordMethod = "pwd";

    /// <summary>Signed in with password and an authenticator code or recovery code.</summary>
    public const string MfaMethod = "mfa";

    public const string LoginPurpose = "login";
    public const string SetupPurpose = "setup";
}
