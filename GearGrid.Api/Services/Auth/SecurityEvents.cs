using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;

namespace GearGrid.Services.Auth;

/// <summary>
/// The security audit trail. Every event goes to the "GearGrid.Security" log category with a fixed event id
/// and the client IP, so it can be filtered, alerted on and shipped to log storage in production.
/// Never logs passwords, codes, secrets or tokens.
/// </summary>
public sealed partial class SecurityEvents
{
    public const string Category = "GearGrid.Security";

    private readonly ILogger _logger;
    private readonly IHttpContextAccessor _http;

    public SecurityEvents(ILoggerFactory loggerFactory, IHttpContextAccessor http)
    {
        _logger = loggerFactory.CreateLogger(Category);
        _http = http;
    }

    private string Ip => _http.HttpContext?.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    public void Registered(int userId, string role) => LogRegistered(_logger, userId, role, Ip);
    public void SignedIn(int userId, string method) => LogSignedIn(_logger, userId, method, Ip);
    public void UnknownAccount() => LogUnknownAccount(_logger, Ip);
    public void WrongPassword(int userId) => LogWrongPassword(_logger, userId, Ip);
    public void WrongMfaCode(int userId, string method) => LogWrongMfaCode(_logger, userId, method, Ip);
    public void AccountLocked(int userId, int minutes) => LogAccountLocked(_logger, userId, minutes, Ip);
    public void LockedAttempt(int userId) => LogLockedAttempt(_logger, userId, Ip);
    public void PasswordPaused(int? userId, int minutes) => LogPasswordPaused(_logger, userId?.ToString() ?? "unknown", minutes, Ip);
    public void PausedPasswordAttempt() => LogPausedPasswordAttempt(_logger, Ip);
    public void MfaEnabled(int userId) => LogMfaEnabled(_logger, userId, Ip);
    public void MfaDisabled(int userId) => LogMfaDisabled(_logger, userId, Ip);
    public void RecoveryCodeUsed(int userId) => LogRecoveryCodeUsed(_logger, userId, Ip);
    public void RecoveryCodesReplaced(int userId) => LogRecoveryCodesReplaced(_logger, userId, Ip);
    public void MfaResetByAdmin(int adminId, int userId) => LogMfaResetByAdmin(_logger, adminId, userId, Ip);
    public void SessionRejected(string reason) => LogSessionRejected(_logger, reason, Ip);
    public void AccessDenied(string? userId, string path) => LogAccessDenied(_logger, Clean(userId ?? "anonymous"), Clean(path), Ip);
    public void RateLimited(string path) => LogRateLimited(_logger, Clean(path), Ip);
    public void UploadRejected(int userId, string fileName) => LogUploadRejected(_logger, userId, Clean(fileName), Ip);
    public void CompanyReviewed(int adminId, int companyId, string status) => LogCompanyReviewed(_logger, adminId, companyId, status, Ip);

    /// <summary>
    /// Text that comes from the client (file names, URL paths) is logged with control characters such as line
    /// breaks replaced by "?", and shortened, so it can't add fake lines to a text log.
    /// </summary>
    public static string Clean(string? value, int maxLength = 200)
    {
        if (string.IsNullOrEmpty(value))
        {
            return string.Empty;
        }

        var shortened = value.Length > maxLength ? value[..maxLength] + "..." : value;
        return string.Create(shortened.Length, shortened, (span, source) =>
        {
            for (var i = 0; i < source.Length; i++)
            {
                span[i] = char.IsControl(source[i]) || char.GetUnicodeCategory(source[i]) is UnicodeCategory.LineSeparator or UnicodeCategory.ParagraphSeparator
                    ? '?'
                    : source[i];
            }
        });
    }

    [LoggerMessage(1000, LogLevel.Information, "Security: user {UserId} registered as {Role} from {Ip}")]
    private static partial void LogRegistered(ILogger logger, int userId, string role, string ip);

    [LoggerMessage(1001, LogLevel.Information, "Security: user {UserId} signed in ({Method}) from {Ip}")]
    private static partial void LogSignedIn(ILogger logger, int userId, string method, string ip);

    [LoggerMessage(1002, LogLevel.Warning, "Security: sign-in for an unknown account from {Ip}")]
    private static partial void LogUnknownAccount(ILogger logger, string ip);

    [LoggerMessage(1003, LogLevel.Warning, "Security: wrong password for user {UserId} from {Ip}")]
    private static partial void LogWrongPassword(ILogger logger, int userId, string ip);

    [LoggerMessage(1004, LogLevel.Warning, "Security: wrong {Method} for user {UserId} from {Ip}")]
    private static partial void LogWrongMfaCode(ILogger logger, int userId, string method, string ip);

    [LoggerMessage(1005, LogLevel.Warning, "Security: user {UserId} locked for {Minutes} minutes after repeated wrong codes, last from {Ip}")]
    private static partial void LogAccountLocked(ILogger logger, int userId, int minutes, string ip);

    [LoggerMessage(1006, LogLevel.Warning, "Security: attempt on locked user {UserId} from {Ip}")]
    private static partial void LogLockedAttempt(ILogger logger, int userId, string ip);

    [LoggerMessage(1007, LogLevel.Warning, "Security: password attempts for user {UserId} from {Ip} paused for {Minutes} minutes after repeated failures")]
    private static partial void LogPasswordPaused(ILogger logger, string userId, int minutes, string ip);

    [LoggerMessage(1008, LogLevel.Warning, "Security: password attempt while paused from {Ip}")]
    private static partial void LogPausedPasswordAttempt(ILogger logger, string ip);

    [LoggerMessage(1010, LogLevel.Information, "Security: user {UserId} turned on two-step verification from {Ip}")]
    private static partial void LogMfaEnabled(ILogger logger, int userId, string ip);

    [LoggerMessage(1011, LogLevel.Warning, "Security: user {UserId} turned off two-step verification from {Ip}")]
    private static partial void LogMfaDisabled(ILogger logger, int userId, string ip);

    [LoggerMessage(1012, LogLevel.Warning, "Security: user {UserId} signed in with a recovery code from {Ip}")]
    private static partial void LogRecoveryCodeUsed(ILogger logger, int userId, string ip);

    [LoggerMessage(1013, LogLevel.Information, "Security: user {UserId} replaced their recovery codes from {Ip}")]
    private static partial void LogRecoveryCodesReplaced(ILogger logger, int userId, string ip);

    [LoggerMessage(1014, LogLevel.Warning, "Security: admin {AdminId} reset two-step verification for user {UserId} from {Ip}")]
    private static partial void LogMfaResetByAdmin(ILogger logger, int adminId, int userId, string ip);

    [LoggerMessage(1020, LogLevel.Warning, "Security: session rejected ({Reason}) from {Ip}")]
    private static partial void LogSessionRejected(ILogger logger, string reason, string ip);

    [LoggerMessage(1021, LogLevel.Warning, "Security: access denied for user {UserId} to {Path} from {Ip}")]
    private static partial void LogAccessDenied(ILogger logger, string userId, string path, string ip);

    [LoggerMessage(1022, LogLevel.Warning, "Security: rate limit hit on {Path} from {Ip}")]
    private static partial void LogRateLimited(ILogger logger, string path, string ip);

    [LoggerMessage(1030, LogLevel.Warning, "Security: provider {UserId} uploaded {FileName}, which is not a JPG, PNG or WebP image, from {Ip}")]
    private static partial void LogUploadRejected(ILogger logger, int userId, string fileName, string ip);

    [LoggerMessage(1040, LogLevel.Information, "Security: admin {AdminId} set company {CompanyId} to {Status} from {Ip}")]
    private static partial void LogCompanyReviewed(ILogger logger, int adminId, int companyId, string status, string ip);
}

/// <summary>Logs 403s (signed in, but not allowed) to the security trail, then responds as usual.</summary>
public sealed class AuditingAuthorizationResultHandler : IAuthorizationMiddlewareResultHandler
{
    private readonly AuthorizationMiddlewareResultHandler _default = new();

    public Task HandleAsync(RequestDelegate next, HttpContext context, AuthorizationPolicy policy, PolicyAuthorizationResult result)
    {
        if (result.Forbidden)
        {
            context.RequestServices.GetRequiredService<SecurityEvents>()
                .AccessDenied(context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, context.Request.Path);
        }

        return _default.HandleAsync(next, context, policy, result);
    }
}
