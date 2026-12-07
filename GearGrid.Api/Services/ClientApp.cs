namespace GearGrid.Services;

/// <summary>
/// Serves the Angular app from the API's own address when its production build has been copied into wwwroot
/// (see scripts/publish.ps1). Page addresses such as /browse or /bookings/5 only exist inside the Angular app, so
/// a refresh there must return index.html. API routes, images and real files are left alone, so a wrong
/// /api address is still a 404 ProblemDetails. Without a build in wwwroot (local development) this does nothing.
/// </summary>
public static class ClientApp
{
    public const string IndexPath = "/index.html";

    private static readonly PathString[] ServerPaths = ["/api", "/images", "/swagger"];

    /// <summary>Call after UseRouting and before UseStaticFiles.</summary>
    public static void UseClientApp(this WebApplication app)
    {
        if (!app.Environment.WebRootFileProvider.GetFileInfo(IndexPath).Exists)
        {
            return;
        }

        app.Use((context, next) =>
        {
            if (IsPageRequest(context))
            {
                context.Request.Path = IndexPath;
            }

            return next(context);
        });
    }

    private static bool IsPageRequest(HttpContext context)
    {
        var request = context.Request;
        return context.GetEndpoint() is null
            && (HttpMethods.IsGet(request.Method) || HttpMethods.IsHead(request.Method))
            && !Path.HasExtension(request.Path.Value)
            && !ServerPaths.Any(path => request.Path.StartsWithSegments(path));
    }
}
