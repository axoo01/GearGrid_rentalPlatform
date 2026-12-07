using GearGrid.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GearGrid.Services.Auth;

/// <summary>
/// Account lockout for second-factor checks: authenticator codes, recovery codes, and the password re-check when
/// turning MFA off. These all need a correct password or a session first, so a stranger can't use them to lock
/// someone out. (Wrong sign-in passwords are limited per email and IP by <see cref="PasswordThrottle"/> instead.)
/// <para>
/// Every change is one conditional UPDATE in the database, so parallel requests can't get extra guesses or reuse a
/// code: an attempt is reserved (the counter goes up) before the code is checked, a failure that reaches the limit
/// locks the account, and a success clears the counter.
/// </para>
/// </summary>
public sealed class LoginGuard
{
    private readonly ApplicationDbContext _context;
    private readonly TimeProvider _time;
    private readonly AuthSecurityOptions _options;

    public LoginGuard(ApplicationDbContext context, TimeProvider time, IOptions<AuthSecurityOptions> options)
    {
        _context = context;
        _time = time;
        _options = options.Value;
    }

    private DateTime Now => _time.GetUtcNow().UtcDateTime;

    /// <summary>Minutes left on the lockout, rounded up, or null when the account isn't locked.</summary>
    public async Task<int?> LockedMinutesLeftAsync(int userId, CancellationToken cancellationToken)
    {
        var end = await _context.Users
            .Where(user => user.UserId == userId)
            .Select(user => user.LockoutEndUtc)
            .SingleOrDefaultAsync(cancellationToken);

        var now = Now;
        return end is { } until && until > now ? Math.Max(1, (int)Math.Ceiling((until - now).TotalMinutes)) : null;
    }

    /// <summary>
    /// Reserves one attempt before a code is checked. Returns null when the attempt may go ahead, or the minutes
    /// left when the account is locked or has no attempts left.
    /// </summary>
    public async Task<int?> TryBeginAttemptAsync(int userId, CancellationToken cancellationToken)
    {
        var now = Now;
        var max = _options.MaxFailedAttempts;
        var reserved = await _context.Users
            .Where(user => user.UserId == userId
                && (user.LockoutEndUtc == null || user.LockoutEndUtc <= now)
                && user.FailedLoginCount < max)
            .ExecuteUpdateAsync(set => set.SetProperty(user => user.FailedLoginCount, user => user.FailedLoginCount + 1), cancellationToken);

        if (reserved == 1)
        {
            return null;
        }

        // No attempts left but no lockout yet: parallel attempts used them up, or a request stopped before it
        // finished. Lock now so the account can't stay stuck at the limit.
        await LockIfAtLimitAsync(userId, cancellationToken);
        return await LockedMinutesLeftAsync(userId, cancellationToken) ?? _options.LockoutMinutes;
    }

    /// <summary>The code was wrong. Returns true when this failure locked the account.</summary>
    public Task<bool> RegisterFailureAsync(int userId, CancellationToken cancellationToken) =>
        LockIfAtLimitAsync(userId, cancellationToken);

    /// <summary>The code was right: clear the counter and any lockout.</summary>
    public Task RegisterSuccessAsync(int userId, CancellationToken cancellationToken) =>
        _context.Users
            .Where(user => user.UserId == userId)
            .ExecuteUpdateAsync(set => set
                .SetProperty(user => user.FailedLoginCount, 0)
                .SetProperty(user => user.LockoutEndUtc, (DateTime?)null), cancellationToken);

    /// <summary>
    /// Records that an authenticator code's 30-second step has been used. Returns false when that step, or a later
    /// one, was already used, so the same code can't be accepted twice, even by two requests at once.
    /// </summary>
    public async Task<bool> TryUseTotpStepAsync(int userId, long timeStep, CancellationToken cancellationToken) =>
        await _context.Users
            .Where(user => user.UserId == userId
                && (user.TotpLastUsedTimeStep == null || user.TotpLastUsedTimeStep < timeStep))
            .ExecuteUpdateAsync(set => set.SetProperty(user => user.TotpLastUsedTimeStep, timeStep), cancellationToken) == 1;

    public string LockedMessage(int minutesLeft) =>
        $"Too many failed attempts. Try again in {minutesLeft} minute{(minutesLeft == 1 ? "" : "s")}.";

    private async Task<bool> LockIfAtLimitAsync(int userId, CancellationToken cancellationToken)
    {
        var now = Now;
        var max = _options.MaxFailedAttempts;
        DateTime? lockoutEnd = now.AddMinutes(_options.LockoutMinutes);
        return await _context.Users
            .Where(user => user.UserId == userId
                && user.FailedLoginCount >= max
                && (user.LockoutEndUtc == null || user.LockoutEndUtc <= now))
            .ExecuteUpdateAsync(set => set
                .SetProperty(user => user.FailedLoginCount, 0)
                .SetProperty(user => user.LockoutEndUtc, lockoutEnd), cancellationToken) == 1;
    }
}
