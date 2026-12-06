using GearGrid.Models;
using Microsoft.Extensions.Options;

namespace GearGrid.Services.Auth;

/// <summary>
/// Account lockout: wrong passwords and wrong MFA codes count towards the same limit. When it is reached the
/// account is locked for a while and the counter starts again. A correct sign-in resets it.
/// Changes are made on the tracked <see cref="User"/>; the caller saves them.
/// </summary>
public sealed class LoginGuard
{
    private readonly TimeProvider _time;
    private readonly AuthSecurityOptions _options;

    public LoginGuard(TimeProvider time, IOptions<AuthSecurityOptions> options)
    {
        _time = time;
        _options = options.Value;
    }

    /// <summary>Minutes left on the lockout, rounded up, or null when the account isn't locked.</summary>
    public int? LockedMinutesLeft(User user)
    {
        var now = _time.GetUtcNow().UtcDateTime;
        if (user.LockoutEndUtc is not { } end || end <= now)
        {
            return null;
        }

        return (int)Math.Ceiling((end - now).TotalMinutes);
    }

    /// <summary>Records a failure. Returns true when this failure locked the account.</summary>
    public bool RegisterFailure(User user)
    {
        user.FailedLoginCount++;
        if (user.FailedLoginCount < _options.MaxFailedAttempts)
        {
            return false;
        }

        user.FailedLoginCount = 0;
        user.LockoutEndUtc = _time.GetUtcNow().UtcDateTime.AddMinutes(_options.LockoutMinutes);
        return true;
    }

    public void RegisterSuccess(User user)
    {
        user.FailedLoginCount = 0;
        user.LockoutEndUtc = null;
    }

    public string LockedMessage(int minutesLeft) =>
        $"Too many failed attempts. Try again in {minutesLeft} minute{(minutesLeft == 1 ? "" : "s")}.";
}
