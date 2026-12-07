using System.Text;
using GearGrid.Services.Auth;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Time.Testing;
using OtpNet;

namespace GearGrid.Api.Tests.Auth;

/// <summary>
/// Proves the codes are the standard ones every authenticator app computes (Google Authenticator, Microsoft
/// Authenticator, Authy, 1Password, ...). Apps compute codes on the phone from the shared secret and the clock,
/// so they work offline; the only requirement is that both clocks are roughly right.
/// </summary>
public sealed class TotpStandardTests
{
    // RFC 6238 Appendix B test secret for SHA-1: the ASCII bytes of "12345678901234567890".
    private static readonly string Rfc6238Secret = Base32Encoding.ToString(Encoding.ASCII.GetBytes("12345678901234567890"));

    [Theory]
    [InlineData(59L, "287082")]           // RFC 8-digit value 94287082
    [InlineData(1111111109L, "081804")]   // 07081804
    [InlineData(1111111111L, "050471")]   // 14050471
    [InlineData(1234567890L, "005924")]   // 89005924
    [InlineData(2000000000L, "279037")]   // 69279037
    [InlineData(20000000000L, "353130")]  // 65353130
    public void Codes_match_the_RFC_6238_test_vectors(long unixSeconds, string expected)
    {
        var service = ServiceAt(DateTimeOffset.FromUnixTimeSeconds(unixSeconds));

        Assert.True(service.TryVerify(Rfc6238Secret, expected, lastUsedTimeStep: null, out var step));
        Assert.Equal(unixSeconds / 30, step);
    }

    [Fact]
    public void A_code_from_another_secret_is_rejected()
    {
        var service = ServiceAt(DateTimeOffset.FromUnixTimeSeconds(59));
        var otherSecret = Base32Encoding.ToString(Encoding.ASCII.GetBytes("abcdefghijabcdefghij"));

        Assert.False(service.TryVerify(otherSecret, "287082", null, out _));
    }

    [Fact]
    public void The_setup_link_uses_the_format_authenticator_apps_read()
    {
        // https://github.com/google/google-authenticator/wiki/Key-Uri-Format
        var secret = ServiceAt(DateTimeOffset.UtcNow).GenerateSecret();
        var uri = new Uri(TotpService.BuildOtpAuthUri("eric.provider@geargrid.test", secret));

        Assert.Equal("otpauth", uri.Scheme);
        Assert.Equal("totp", uri.Host);
        Assert.Equal("/GearGrid:eric.provider@geargrid.test", Uri.UnescapeDataString(uri.AbsolutePath));

        var query = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(uri.Query);
        Assert.Equal(secret, query["secret"].ToString());
        Assert.Equal("GearGrid", query["issuer"].ToString());
        Assert.Equal("SHA1", query["algorithm"].ToString());
        Assert.Equal("6", query["digits"].ToString());
        Assert.Equal("30", query["period"].ToString());
    }

    [Fact]
    public void Secrets_are_160_bit_unpadded_base32()
    {
        var secret = ServiceAt(DateTimeOffset.UtcNow).GenerateSecret();

        Assert.Matches("^[A-Z2-7]{32}$", secret); // 20 bytes = 32 Base32 characters, no '=' padding
        Assert.Equal(20, Base32Encoding.ToBytes(secret).Length);
    }

    [Fact]
    public void The_manual_key_can_be_typed_with_or_without_spaces()
    {
        var secret = ServiceAt(DateTimeOffset.UtcNow).GenerateSecret();
        var typed = TotpService.FormatForManualEntry(secret);

        Assert.Matches("^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$", typed);
        Assert.Equal(secret, typed.Replace(" ", ""));
    }

    [Fact]
    public void The_qr_code_is_a_png_of_a_scannable_size()
    {
        var secret = ServiceAt(DateTimeOffset.UtcNow).GenerateSecret();
        var dataUri = TotpService.RenderQrCodeDataUri(TotpService.BuildOtpAuthUri("a.very.long.email.address.for.testing@geargrid.local", secret));
        var png = Convert.FromBase64String(dataUri["data:image/png;base64,".Length..]);

        Assert.Equal(new byte[] { 0x89, 0x50, 0x4E, 0x47 }, png[..4]);
        var width = System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(16, 4));
        Assert.InRange(width, 180, 340); // shown at natural size in a ~360px wide dialog
    }

    private static TotpService ServiceAt(DateTimeOffset now) =>
        new(new EphemeralDataProtectionProvider(), new FakeTimeProvider(now));
}
