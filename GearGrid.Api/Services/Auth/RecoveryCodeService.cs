using System.Security.Cryptography;
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GearGrid.Services.Auth;

/// <summary>
/// One-time backup codes for when the authenticator app isn't available. Codes look like "K7PQ2-XM4DT"
/// (10 characters from a 32-letter alphabet without look-alikes, about 50 bits each) and are stored
/// hashed with the same hasher as passwords.
/// </summary>
public sealed class RecoveryCodeService
{
    private const string Alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private const int CodeLength = 10;

    private readonly ApplicationDbContext _context;
    private readonly TimeProvider _time;
    private readonly AuthSecurityOptions _options;
    private readonly PasswordHasher<User> _hasher = new();

    public RecoveryCodeService(ApplicationDbContext context, TimeProvider time, IOptions<AuthSecurityOptions> options)
    {
        _context = context;
        _time = time;
        _options = options.Value;
    }

    /// <summary>
    /// Replaces all of the user's codes with a new set and returns the plain codes. They are shown once;
    /// only hashes are saved. Call SaveChangesAsync afterwards.
    /// </summary>
    public async Task<IReadOnlyList<string>> ReplaceCodesAsync(User user, CancellationToken cancellationToken)
    {
        var existing = await _context.RecoveryCodes.Where(code => code.UserId == user.UserId).ToListAsync(cancellationToken);
        _context.RecoveryCodes.RemoveRange(existing);

        var now = _time.GetUtcNow().UtcDateTime;
        var codes = new List<string>(_options.RecoveryCodeCount);
        for (var i = 0; i < _options.RecoveryCodeCount; i++)
        {
            var raw = new string(Enumerable.Range(0, CodeLength)
                .Select(_ => Alphabet[RandomNumberGenerator.GetInt32(Alphabet.Length)])
                .ToArray());
            codes.Add($"{raw[..5]}-{raw[5..]}");
            _context.RecoveryCodes.Add(new RecoveryCode
            {
                UserId = user.UserId,
                CodeHash = _hasher.HashPassword(user, raw),
                CreatedAt = now
            });
        }

        return codes;
    }

    /// <summary>
    /// Marks a matching unused code as used and returns true. Saved straight away with one conditional UPDATE
    /// ("only if still unused"), so two requests with the same code can't both succeed.
    /// </summary>
    public async Task<bool> TryRedeemAsync(User user, string? code, CancellationToken cancellationToken)
    {
        var normalized = Normalize(code);
        if (normalized is null)
        {
            return false;
        }

        var unused = await _context.RecoveryCodes
            .AsNoTracking()
            .Where(candidate => candidate.UserId == user.UserId && candidate.UsedAt == null)
            .Select(candidate => new { candidate.RecoveryCodeId, candidate.CodeHash })
            .ToListAsync(cancellationToken);

        var match = unused.FirstOrDefault(candidate =>
            _hasher.VerifyHashedPassword(user, candidate.CodeHash, normalized) != PasswordVerificationResult.Failed);
        if (match is null)
        {
            return false;
        }

        DateTime? usedAt = _time.GetUtcNow().UtcDateTime;
        return await _context.RecoveryCodes
            .Where(candidate => candidate.RecoveryCodeId == match.RecoveryCodeId && candidate.UsedAt == null)
            .ExecuteUpdateAsync(set => set.SetProperty(candidate => candidate.UsedAt, usedAt), cancellationToken) == 1;
    }

    public Task<int> CountUnusedAsync(int userId, CancellationToken cancellationToken) =>
        _context.RecoveryCodes.CountAsync(code => code.UserId == userId && code.UsedAt == null, cancellationToken);

    /// <summary>Case, spaces and dashes don't matter: "k7pq2 xm4dt" matches "K7PQ2-XM4DT".</summary>
    public static string? Normalize(string? code)
    {
        if (string.IsNullOrWhiteSpace(code))
        {
            return null;
        }

        var cleaned = new string(code.Where(char.IsLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
        return cleaned.Length == CodeLength ? cleaned : null;
    }
}
