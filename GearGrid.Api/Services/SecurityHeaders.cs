namespace GearGrid.Services;

/// <summary>
/// Adds browser security headers to every API response. The API only returns JSON and equipment images,
/// so it can use a strict policy: nothing may run, frame it or be loaded from it as a page.
/// Swagger UI (Development only) needs scripts and styles, so it gets a relaxed CSP.
/// </summary>
public sealed class SecurityHeaders
{
    private const string ApiPolicy = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    private const string SwaggerPolicy = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'";

    private readonly RequestDelegate _next;

    public SecurityHeaders(RequestDelegate next) => _next = next;

    public Task InvokeAsync(HttpContext context)
    {
        context.Response.OnStarting(() =>
        {
            var headers = context.Response.Headers;
            // Don't guess content types (e.g. treat an uploaded file as HTML or script).
            headers.XContentTypeOptions = "nosniff";
            // Never show API responses inside a frame (clickjacking).
            headers.XFrameOptions = "DENY";
            // Don't leak URLs (which may contain ids) to other sites.
            headers["Referrer-Policy"] = "no-referrer";
            // No camera, microphone, location etc. for anything served from here.
            headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()";
            headers.ContentSecurityPolicy = context.Request.Path.StartsWithSegments("/swagger") ? SwaggerPolicy : ApiPolicy;
            return Task.CompletedTask;
        });

        return _next(context);
    }
}
