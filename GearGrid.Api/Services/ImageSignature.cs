namespace GearGrid.Services;

/// <summary>
/// Identifies an uploaded image by its first bytes ("magic numbers") instead of trusting the file name,
/// so a script or HTML file renamed to photo.jpg is rejected.
/// </summary>
public static class ImageSignature
{
    private const int HeaderLength = 12;

    /// <summary>".jpg", ".png" or ".webp" when the content really is that image type; otherwise null.</summary>
    public static async Task<string?> DetectExtensionAsync(IFormFile file, CancellationToken cancellationToken)
    {
        var header = new byte[HeaderLength];
        await using var stream = file.OpenReadStream();
        var read = await stream.ReadAtLeastAsync(header, HeaderLength, throwOnEndOfStream: false, cancellationToken);
        return Detect(header.AsSpan(0, read));
    }

    public static string? Detect(ReadOnlySpan<byte> header)
    {
        // JPEG: FF D8 FF
        if (header.Length >= 3 && header[0] == 0xFF && header[1] == 0xD8 && header[2] == 0xFF)
        {
            return ".jpg";
        }

        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (header.Length >= 8 && header[..8].SequenceEqual(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }))
        {
            return ".png";
        }

        // WebP: "RIFF" <4-byte size> "WEBP"
        if (header.Length >= 12 && header[..4].SequenceEqual("RIFF"u8) && header[8..12].SequenceEqual("WEBP"u8))
        {
            return ".webp";
        }

        return null;
    }
}
