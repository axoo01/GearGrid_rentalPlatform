using System.ComponentModel.DataAnnotations;

namespace GearGrid.Models;

/// <summary>
/// One security event (sign-in, lockout, MFA change, denied access, rejected upload...), kept in the database so
/// the audit trail survives restarts and hosts that discard console output. Written by SecurityAuditWriter from the
/// "GearGrid.Security" log category; never contains passwords, codes, secrets or tokens.
/// </summary>
public class SecurityAuditLog
{
    public const int MessageMaxLength = 1024;

    [Key]
    public long SecurityAuditLogId { get; set; }

    public DateTime OccurredAtUtc { get; set; }

    /// <summary>The fixed event id, e.g. 1003 for a wrong password (see SecurityEvents).</summary>
    public int EventId { get; set; }

    [Required]
    [MaxLength(64)]
    public string EventName { get; set; } = string.Empty;

    [Required]
    [MaxLength(16)]
    public string Level { get; set; } = string.Empty;

    /// <summary>The user the event is about, when known. No foreign key, so entries outlive deleted users.</summary>
    public int? UserId { get; set; }

    [MaxLength(45)]
    public string? IpAddress { get; set; }

    [Required]
    [MaxLength(MessageMaxLength)]
    public string Message { get; set; } = string.Empty;
}
