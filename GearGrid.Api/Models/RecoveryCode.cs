using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace GearGrid.Models;

/// <summary>
/// A one-time backup code for signing in without the authenticator app. Only a hash is stored,
/// the same way as passwords; the plain codes are shown to the user once when they are created.
/// </summary>
public class RecoveryCode
{
    [Key]
    public int RecoveryCodeId { get; set; }

    public int UserId { get; set; }

    [Required]
    public string CodeHash { get; set; } = string.Empty;

    /// <summary>Set when the code is used. A used code is never accepted again.</summary>
    public DateTime? UsedAt { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [ForeignKey(nameof(UserId))]
    public User User { get; set; } = null!;
}
