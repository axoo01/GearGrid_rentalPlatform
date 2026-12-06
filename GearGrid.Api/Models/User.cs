using System.ComponentModel.DataAnnotations;

namespace GearGrid.Models;

public class User
{
    [Key]
    public int UserId { get; set; }

    [Required]
    [MaxLength(100)]
    public string FullName { get; set; } = string.Empty;

    [Required]
    [MaxLength(150)]
    public string Email { get; set; } = string.Empty;

    [Required]
    public string PasswordHash { get; set; } = string.Empty;

    [Required]
    [MaxLength(20)]
    public string PhoneNumber { get; set; } = string.Empty;

    [MaxLength(50)]
    public string? NationalIdOrPassport { get; set; }

    [Required]
    public string Role { get; set; } = "Renter";

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    // ---- Authenticator-app MFA (TOTP, RFC 6238) ----

    /// <summary>True once the user has confirmed an authenticator code. Required for Admin and Provider.</summary>
    public bool TwoFactorEnabled { get; set; }

    /// <summary>
    /// The TOTP secret, encrypted with ASP.NET Core Data Protection. Set during setup (before it is confirmed)
    /// and kept while MFA is on. Never stored or logged in plain text.
    /// </summary>
    [MaxLength(512)]
    public string? TotpSecretProtected { get; set; }

    /// <summary>The 30-second time step of the last accepted code, so a code can't be used twice.</summary>
    public long? TotpLastUsedTimeStep { get; set; }

    // ---- Lockout: wrong passwords and wrong MFA codes share one counter ----

    public int FailedLoginCount { get; set; }

    public DateTime? LockoutEndUtc { get; set; }

    /// <summary>
    /// Changes whenever sign-in security changes (MFA turned on/off or reset, recovery codes replaced).
    /// Every JWT carries it, and tokens with an old stamp are rejected, which signs out other sessions.
    /// </summary>
    [Required]
    [MaxLength(64)]
    public string SecurityStamp { get; set; } = Guid.NewGuid().ToString("N");

    public ICollection<RecoveryCode> RecoveryCodes { get; set; } = new List<RecoveryCode>();

    public Company? Company { get; set; }

    public ICollection<RentalOrder> RentalOrders { get; set; } = new List<RentalOrder>();
}
