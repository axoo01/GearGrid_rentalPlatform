using Microsoft.AspNetCore.DataProtection;
using OtpNet;
using QRCoder;

namespace GearGrid.Services.Auth;

/// <summary>
/// Time-based one-time passwords (RFC 6238), compatible with Google Authenticator, Microsoft Authenticator
/// and similar apps: SHA-1, 6 digits, 30-second steps. Secrets are encrypted at rest with Data Protection.
/// </summary>
public sealed class TotpService
{
    public const string Issuer = "GearGrid";
    private const int SecretBytes = 20; // 160 bits, as recommended by RFC 4226
    // 4px per QR square gives an image of about 270px that the client shows at its natural size.
    // Scaling a QR code to a non-integer size makes squares uneven and harder for phone cameras to read.
    private const int QrPixelsPerModule = 4;

    private readonly IDataProtector _protector;
    private readonly TimeProvider _time;

    public TotpService(IDataProtectionProvider dataProtection, TimeProvider time)
    {
        _protector = dataProtection.CreateProtector("GearGrid.Mfa.TotpSecret.v1");
        _time = time;
    }

    /// <summary>A new random secret, Base32 encoded (the form people can type into an app).</summary>
    public string GenerateSecret() => Base32Encoding.ToString(KeyGeneration.GenerateRandomKey(SecretBytes));

    public string Protect(string base32Secret) => _protector.Protect(base32Secret);

    public string Unprotect(string protectedSecret) => _protector.Unprotect(protectedSecret);

    /// <summary>The otpauth:// link that authenticator apps read from the QR code.</summary>
    public static string BuildOtpAuthUri(string email, string base32Secret)
    {
        var label = Uri.EscapeDataString($"{Issuer}:{email}");
        return $"otpauth://totp/{label}?secret={base32Secret}&issuer={Uri.EscapeDataString(Issuer)}&algorithm=SHA1&digits=6&period=30";
    }

    /// <summary>The QR code as a PNG data URI, so the client can show it without an extra library.</summary>
    public static string RenderQrCodeDataUri(string otpAuthUri)
    {
        using var generator = new QRCodeGenerator();
        using var data = generator.CreateQrCode(otpAuthUri, QRCodeGenerator.ECCLevel.Q);
        var png = new PngByteQRCode(data).GetGraphic(QrPixelsPerModule);
        return "data:image/png;base64," + Convert.ToBase64String(png);
    }

    /// <summary>Spaces in the secret make it easier to type: "ABCD EFGH ...".</summary>
    public static string FormatForManualEntry(string base32Secret) =>
        string.Join(' ', Enumerable.Range(0, (base32Secret.Length + 3) / 4)
            .Select(i => base32Secret.Substring(i * 4, Math.Min(4, base32Secret.Length - i * 4))));

    /// <summary>
    /// Checks a 6-digit code against the secret. Accepts the current step and one step either side
    /// (about ±30 seconds of clock drift), and rejects any step at or before <paramref name="lastUsedTimeStep"/>
    /// so the same code can't be replayed.
    /// </summary>
    public bool TryVerify(string base32Secret, string? code, long? lastUsedTimeStep, out long matchedTimeStep)
    {
        matchedTimeStep = 0;
        var digits = NormalizeCode(code);
        if (digits is null)
        {
            return false;
        }

        var totp = new Totp(Base32Encoding.ToBytes(base32Secret));
        var now = _time.GetUtcNow().UtcDateTime;
        if (!totp.VerifyTotp(now, digits, out matchedTimeStep, new VerificationWindow(previous: 1, future: 1)))
        {
            return false;
        }

        return lastUsedTimeStep is null || matchedTimeStep > lastUsedTimeStep.Value;
    }

    /// <summary>"123 456" and "123-456" are accepted; anything that isn't exactly 6 digits is not.</summary>
    public static string? NormalizeCode(string? code)
    {
        if (string.IsNullOrWhiteSpace(code))
        {
            return null;
        }

        var digits = new string(code.Where(c => c is not (' ' or '-')).ToArray());
        return digits.Length == 6 && digits.All(char.IsAsciiDigit) ? digits : null;
    }
}
