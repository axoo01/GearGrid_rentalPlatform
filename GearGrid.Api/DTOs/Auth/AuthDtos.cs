using System.ComponentModel.DataAnnotations;

namespace GearGrid.DTOs.Auth;

public sealed class RegisterRequest
{
    [Required]
    [MaxLength(100)]
    public string FullName { get; set; } = string.Empty;

    [Required]
    [EmailAddress]
    [MaxLength(150)]
    public string Email { get; set; } = string.Empty;

    [Required]
    [Phone]
    [MaxLength(20)]
    public string PhoneNumber { get; set; } = string.Empty;

    [Required]
    [MinLength(8, ErrorMessage = "Use at least 8 characters.")]
    [MaxLength(100)]
    public string Password { get; set; } = string.Empty;

    [Required]
    [RegularExpression("^(Renter|Provider)$", ErrorMessage = "Role must be Renter or Provider.")]
    public string Role { get; set; } = string.Empty;
}

public sealed class LoginRequest
{
    [Required]
    [EmailAddress]
    [MaxLength(150)]
    public string Email { get; set; } = string.Empty;

    [Required]
    [MaxLength(100)]
    public string Password { get; set; } = string.Empty;
}

/// <summary>A signed-in session: the JWT plus who it belongs to.</summary>
public sealed class AuthResponse
{
    public string Token { get; set; } = string.Empty;
    public int UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
    public DateTime ExpiresAt { get; set; }
    public bool TwoFactorEnabled { get; set; }
}

public static class LoginStatus
{
    /// <summary>Signed in: <c>auth</c> holds the session.</summary>
    public const string Authenticated = "Authenticated";

    /// <summary>Password accepted; send a code with <c>mfaToken</c> to POST /api/auth/mfa/verify.</summary>
    public const string MfaRequired = "MfaRequired";

    /// <summary>Password accepted; this role must set up MFA first (POST /api/auth/mfa/setup then /enable with <c>mfaToken</c>).</summary>
    public const string MfaSetupRequired = "MfaSetupRequired";
}

/// <summary>
/// Result of register and login. Exactly one of <c>auth</c> (Authenticated) or <c>mfaToken</c> (the MFA steps) is set.
/// The MFA token only works on the MFA endpoints; keep it in memory, not in storage.
/// </summary>
public sealed class LoginResponse
{
    public string Status { get; set; } = LoginStatus.Authenticated;
    public AuthResponse? Auth { get; set; }
    public string? MfaToken { get; set; }
    public DateTime? MfaTokenExpiresAt { get; set; }
}

public sealed class CurrentUserDto
{
    public int UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
    public bool TwoFactorEnabled { get; set; }

    /// <summary>True for roles that can't turn MFA off (Admin, Provider).</summary>
    public bool TwoFactorRequired { get; set; }
    public int RecoveryCodesLeft { get; set; }
}

/// <summary>Step 2 of login: a 6-digit authenticator code, or one recovery code instead.</summary>
public sealed class MfaVerifyRequest
{
    [MaxLength(16)]
    public string? Code { get; set; }

    [MaxLength(32)]
    public string? RecoveryCode { get; set; }
}

/// <summary>What the user needs to add GearGrid to an authenticator app.</summary>
public sealed class MfaSetupResponse
{
    /// <summary>PNG QR code as a data URI, ready for an &lt;img src&gt;.</summary>
    public string QrCodeDataUri { get; set; } = string.Empty;

    /// <summary>The secret in groups of four, for typing in when the camera can't scan.</summary>
    public string ManualEntryKey { get; set; } = string.Empty;

    public string OtpAuthUri { get; set; } = string.Empty;
}

public sealed class MfaCodeRequest
{
    [Required]
    [MaxLength(16)]
    public string Code { get; set; } = string.Empty;
}

/// <summary>MFA is on: the recovery codes (shown once) and a fresh session.</summary>
public sealed class MfaEnabledResponse
{
    public IReadOnlyList<string> RecoveryCodes { get; set; } = Array.Empty<string>();
    public AuthResponse Auth { get; set; } = new();
}

public sealed class MfaDisableRequest
{
    [Required]
    [MaxLength(100)]
    public string Password { get; set; } = string.Empty;

    [Required]
    [MaxLength(16)]
    public string Code { get; set; } = string.Empty;
}

public sealed class RecoveryCodesResponse
{
    public IReadOnlyList<string> RecoveryCodes { get; set; } = Array.Empty<string>();
}
