using Microsoft.Extensions.Options;

namespace GearGrid.Services.Auth;

/// <summary>
/// Limits password guessing without letting strangers lock real users out. Attempts are counted per email
/// <em>and</em> client IP: after <see cref="AuthSecurityOptions.MaxFailedAttempts"/> wrong passwords in a row, that
/// IP may not try that email again for <see cref="AuthSecurityOptions.LockoutMinutes"/>. The account itself is not
/// locked, so the owner can still sign in from their own network. Unknown emails are counted the same way, so the
/// answers never reveal whether an account exists.
/// <para>
/// An attempt is reserved before the password is checked, so parallel requests can't get more guesses than the
/// limit. A correct password releases it. Kept in memory: the API runs as one instance, and a restart only
/// clears pauses early.
/// </para>
/// </summary>
public sealed class PasswordThrottle
{
    /// <summary>Above this many tracked pairs, expired ones are removed.</summary>
    private const int PruneThreshold = 10_000;

    private readonly Dictionary<string, Entry> _entries = new(StringComparer.Ordinal);
    private readonly Lock _gate = new();
    private readonly TimeProvider _time;
    private readonly AuthSecurityOptions _options;

    public PasswordThrottle(TimeProvider time, IOptions<AuthSecurityOptions> options)
    {
        _time = time;
        _options = options.Value;
    }

    private TimeSpan Window => TimeSpan.FromMinutes(_options.LockoutMinutes);

    /// <summary>
    /// Reserves one password attempt for this email from this IP. Refused while the pair is paused. When the
    /// attempt is the last one allowed, a wrong password pauses the pair; call <see cref="Succeeded"/> if the
    /// password turns out to be right.
    /// </summary>
    public PasswordAttempt TryBegin(string normalizedEmail, string ip)
    {
        var now = _time.GetUtcNow();
        var key = Key(normalizedEmail, ip);
        lock (_gate)
        {
            if (_entries.Count > PruneThreshold)
            {
                Prune(now);
            }

            _entries.TryGetValue(key, out var entry);
            if (entry?.PausedUntil is { } until && until > now)
            {
                return PasswordAttempt.Paused(MinutesLeft(until, now));
            }

            // Failures older than the window, or a pause that has ended, start a fresh count.
            var attempts = entry is null || entry.PausedUntil is not null || now - entry.LastAttempt > Window
                ? 1
                : entry.Attempts + 1;

            if (attempts >= _options.MaxFailedAttempts)
            {
                _entries[key] = new Entry(0, now, now + Window);
                return PasswordAttempt.Last;
            }

            _entries[key] = new Entry(attempts, now, null);
            return PasswordAttempt.Allowed;
        }
    }

    /// <summary>The password was right: forget this pair's failures (and the pause its last attempt set).</summary>
    public void Succeeded(string normalizedEmail, string ip)
    {
        lock (_gate)
        {
            _entries.Remove(Key(normalizedEmail, ip));
        }
    }

    private void Prune(DateTimeOffset now)
    {
        foreach (var (key, entry) in _entries.ToList())
        {
            var expired = entry.PausedUntil is { } until ? until <= now : now - entry.LastAttempt > Window;
            if (expired)
            {
                _entries.Remove(key);
            }
        }
    }

    private static int MinutesLeft(DateTimeOffset until, DateTimeOffset now) =>
        Math.Max(1, (int)Math.Ceiling((until - now).TotalMinutes));

    private static string Key(string normalizedEmail, string ip) => $"{ip}\n{normalizedEmail}";

    private sealed record Entry(int Attempts, DateTimeOffset LastAttempt, DateTimeOffset? PausedUntil);
}

/// <summary>The answer from <see cref="PasswordThrottle.TryBegin"/>.</summary>
public readonly record struct PasswordAttempt(bool IsAllowed, bool IsLast, int MinutesLeft)
{
    public static PasswordAttempt Allowed => new(true, false, 0);

    /// <summary>Allowed, but a wrong password now pauses this email for this IP.</summary>
    public static PasswordAttempt Last => new(true, true, 0);

    public static PasswordAttempt Paused(int minutesLeft) => new(false, false, minutesLeft);
}
