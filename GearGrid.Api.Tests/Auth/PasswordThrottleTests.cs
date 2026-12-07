using GearGrid.Services.Auth;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace GearGrid.Api.Tests.Auth;

/// <summary>Wrong passwords are limited per email and client IP, never for the whole account.</summary>
public sealed class PasswordThrottleTests
{
    private const string Email = "renter@tests.local";
    private const string AttackerIp = "203.0.113.7";
    private const string OwnerIp = "198.51.100.20";

    private readonly FakeTimeProvider _time = new(DateTimeOffset.UtcNow);
    private readonly PasswordThrottle _throttle;

    public PasswordThrottleTests() =>
        _throttle = new PasswordThrottle(_time, Options.Create(new AuthSecurityOptions { MaxFailedAttempts = 5, LockoutMinutes = 15 }));

    [Fact]
    public void The_fifth_attempt_is_the_last_and_then_the_pair_is_paused()
    {
        for (var attempt = 1; attempt <= 4; attempt++)
        {
            Assert.Equal(PasswordAttempt.Allowed, _throttle.TryBegin(Email, AttackerIp));
        }

        Assert.Equal(PasswordAttempt.Last, _throttle.TryBegin(Email, AttackerIp));

        var paused = _throttle.TryBegin(Email, AttackerIp);
        Assert.False(paused.IsAllowed);
        Assert.Equal(15, paused.MinutesLeft);
    }

    [Fact]
    public void A_paused_email_can_still_be_tried_from_another_address_and_other_emails_are_unaffected()
    {
        PauseFromAttacker();

        Assert.True(_throttle.TryBegin(Email, OwnerIp).IsAllowed);
        Assert.True(_throttle.TryBegin("someone.else@tests.local", AttackerIp).IsAllowed);
    }

    [Fact]
    public void The_pause_ends_after_fifteen_minutes()
    {
        PauseFromAttacker();

        _time.Advance(TimeSpan.FromMinutes(15) + TimeSpan.FromSeconds(1));
        Assert.Equal(PasswordAttempt.Allowed, _throttle.TryBegin(Email, AttackerIp));
    }

    [Fact]
    public void A_right_password_clears_the_count_even_on_the_last_attempt()
    {
        for (var attempt = 1; attempt <= 4; attempt++)
        {
            _throttle.TryBegin(Email, AttackerIp);
        }

        Assert.True(_throttle.TryBegin(Email, AttackerIp).IsLast);
        _throttle.Succeeded(Email, AttackerIp);

        Assert.Equal(PasswordAttempt.Allowed, _throttle.TryBegin(Email, AttackerIp));
    }

    [Fact]
    public void Failures_spread_over_more_than_the_window_do_not_add_up()
    {
        for (var attempt = 1; attempt <= 4; attempt++)
        {
            _throttle.TryBegin(Email, AttackerIp);
        }

        _time.Advance(TimeSpan.FromMinutes(16));
        Assert.Equal(PasswordAttempt.Allowed, _throttle.TryBegin(Email, AttackerIp));
    }

    [Fact]
    public void Parallel_attempts_get_no_more_than_the_limit()
    {
        var allowed = 0;
        System.Threading.Tasks.Parallel.For(0, 200, _ =>
        {
            if (_throttle.TryBegin(Email, AttackerIp).IsAllowed)
            {
                Interlocked.Increment(ref allowed);
            }
        });

        Assert.Equal(5, allowed);
    }

    private void PauseFromAttacker()
    {
        for (var attempt = 1; attempt <= 5; attempt++)
        {
            _throttle.TryBegin(Email, AttackerIp);
        }

        Assert.False(_throttle.TryBegin(Email, AttackerIp).IsAllowed);
    }
}
