using System.Text;
using System.Text.Json;
using System.Threading.RateLimiting;
using GearGrid.Data;
using GearGrid.Services;
using GearGrid.Services.Auth;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;

var builder = WebApplication.CreateBuilder(args);

var jwtKey = builder.Configuration["Jwt:Key"];
if (string.IsNullOrWhiteSpace(jwtKey) || Encoding.UTF8.GetByteCount(jwtKey) < 32)
{
    throw new InvalidOperationException("Configure Jwt:Key with a secret of at least 32 bytes using user-secrets or a deployment secret store.");
}

var jwtIssuer = builder.Configuration["Jwt:Issuer"]
    ?? throw new InvalidOperationException("Configure Jwt:Issuer.");
var jwtAudience = builder.Configuration["Jwt:Audience"]
    ?? throw new InvalidOperationException("Configure Jwt:Audience.");

// Add services to the container.
builder.Services.AddControllers()
    .ConfigureApiBehaviorOptions(options =>
    {
        // Automatic 400s: camelCase every error key ("dailyRate", "items[0].name") for JSON and
        // multipart/form-data requests alike, so keys match Angular form control names.
        options.InvalidModelStateResponseFactory = context =>
        {
            var problem = context.HttpContext.RequestServices
                .GetRequiredService<ProblemDetailsFactory>()
                .CreateValidationProblemDetails(context.HttpContext, context.ModelState);
            var camelCased = problem.Errors.ToDictionary(
                entry => string.Join('.', entry.Key.Split('.').Select(JsonNamingPolicy.CamelCase.ConvertName)),
                entry => entry.Value);
            problem.Errors.Clear();
            foreach (var (key, messages) in camelCased)
            {
                problem.Errors[key] = messages;
            }

            return new BadRequestObjectResult(problem) { ContentTypes = { "application/problem+json" } };
        };
    });

// Every error response is RFC 7807 ProblemDetails (application/problem+json) with a traceId.
builder.Services.AddProblemDetails();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Name = "Authorization",
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        In = ParameterLocation.Header,
        Description = "Enter a valid JWT bearer token."
    });
    options.AddSecurityRequirement(document => new OpenApiSecurityRequirement
    {
        [new OpenApiSecuritySchemeReference("Bearer", document)] = new List<string>()
    });
});

// Browsers may only call the API from these origins (the Angular app). Set Cors:AllowedOrigins per environment;
// the app sends the JWT in the Authorization header, not cookies, so credentials are not allowed.
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
if (allowedOrigins.Length == 0 || allowedOrigins.Any(origin => origin.Trim() == "*"))
{
    throw new InvalidOperationException("Configure Cors:AllowedOrigins with the Angular app's exact origin(s); '*' is not allowed.");
}

builder.Services.AddCors(options => options.AddPolicy("AllowAngularClient", policy =>
    policy.WithOrigins(allowedOrigins)
        .WithMethods("GET", "POST", "PUT", "DELETE")
        .WithHeaders("Authorization", "Content-Type")));

// Don't advertise the server software.
builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);

// Two JWT schemes signed with the same key but with different audiences:
// - "Bearer": normal sessions, accepted by every protected endpoint;
// - "MfaPending": short tokens that only the MFA endpoints accept (enter a code, or set up MFA).
// A pending token can't call normal endpoints because its audience doesn't match.
var mfaAudience = AuthTokenService.MfaAudience(builder.Configuration);
TokenValidationParameters TokenParameters(string audience) => new()
{
    ValidateIssuer = true,
    ValidIssuer = jwtIssuer,
    ValidateAudience = true,
    ValidAudience = audience,
    ValidateIssuerSigningKey = true,
    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
    ValidateLifetime = true,
    RequireExpirationTime = true,
    ClockSkew = TimeSpan.FromSeconds(30)
};

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(JwtBearerDefaults.AuthenticationScheme, options =>
    {
        options.TokenValidationParameters = TokenParameters(jwtAudience);
        options.Events = new JwtBearerEvents { OnTokenValidated = SessionValidation.ValidateSessionAsync };
    })
    .AddJwtBearer(AuthConstants.MfaPendingScheme, options =>
    {
        options.TokenValidationParameters = TokenParameters(mfaAudience);
        options.Events = new JwtBearerEvents { OnTokenValidated = SessionValidation.ValidateMfaPendingAsync };
    });
builder.Services.AddAuthorization();

// Check token lifetimes against the same clock that issues them (TimeProvider), so issuing and validating agree.
// A token without an expiry is rejected: replacing the default validator also replaces its RequireExpirationTime check.
foreach (var scheme in new[] { JwtBearerDefaults.AuthenticationScheme, AuthConstants.MfaPendingScheme })
{
    builder.Services.AddOptions<JwtBearerOptions>(scheme).PostConfigure<TimeProvider>((options, time) =>
        options.TokenValidationParameters.LifetimeValidator = (notBefore, expires, _, parameters) =>
        {
            var now = time.GetUtcNow().UtcDateTime;
            return expires is not null
                && (notBefore is null || notBefore.Value <= now + parameters.ClockSkew)
                && expires.Value >= now - parameters.ClockSkew;
        });
}

// MFA, lockout and auth rate limits.
builder.Services.Configure<AuthSecurityOptions>(builder.Configuration.GetSection(AuthSecurityOptions.SectionName));
builder.Services.TryAddSingleton(TimeProvider.System);
builder.Services.AddScoped<AuthTokenService>();
builder.Services.AddScoped<TotpService>();
builder.Services.AddScoped<RecoveryCodeService>();
builder.Services.AddScoped<LoginGuard>();
builder.Services.AddSingleton<PasswordThrottle>();
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<SecurityEvents>();

// The security audit trail is also saved to the SecurityAuditLogs table, in the background, so it survives restarts
// and hosts that discard console output.
builder.Services.AddSingleton<SecurityAuditQueue>();
builder.Services.AddSingleton<ILoggerProvider, SecurityAuditLoggerProvider>();
builder.Services.AddHostedService<SecurityAuditWriter>();
builder.Services.AddSingleton<Microsoft.AspNetCore.Authorization.IAuthorizationMiddlewareResultHandler, AuditingAuthorizationResultHandler>();

// Data Protection encrypts the TOTP secrets. Outside Development the key ring MUST be persisted (and shared between
// instances), otherwise a restart or redeploy loses the keys and every enrolled user is locked out of MFA. So the
// app refuses to start without DataProtection:KeysPath rather than fail later at sign-in.
var dataProtection = builder.Services.AddDataProtection().SetApplicationName("GearGrid");
var keysPath = builder.Configuration["DataProtection:KeysPath"];
if (!string.IsNullOrWhiteSpace(keysPath))
{
    // A relative path is inside the app's folder.
    dataProtection.PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(builder.Environment.ContentRootPath, keysPath)));
}
else if (!builder.Environment.IsDevelopment())
{
    throw new InvalidOperationException(
        "Configure DataProtection:KeysPath (a folder that survives restarts and redeploys). Without it the keys that " +
        "encrypt authenticator secrets are lost on restart and nobody with two-step verification can sign in.");
}

var authRequestsPerMinute = builder.Configuration.GetValue<int?>($"{AuthSecurityOptions.SectionName}:AuthRequestsPerMinute") ?? 10;
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy(AuthConstants.AuthRateLimitPolicy, context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = authRequestsPerMinute,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
    options.OnRejected = async (context, cancellationToken) =>
    {
        context.HttpContext.RequestServices.GetRequiredService<SecurityEvents>().RateLimited(context.HttpContext.Request.Path);
        context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        await context.HttpContext.RequestServices.GetRequiredService<IProblemDetailsService>().WriteAsync(new ProblemDetailsContext
        {
            HttpContext = context.HttpContext,
            ProblemDetails = { Status = StatusCodes.Status429TooManyRequests, Detail = "Too many attempts. Wait a minute and try again." }
        });
    };
});

builder.Services.AddDbContext<ApplicationDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));
builder.Services.AddScoped<BookingService>();

var app = builder.Build();

await using (var scope = app.Services.CreateAsyncScope())
{
    var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    // The well-known demo password is only used in Development. Elsewhere set Seed:AdminPassword
    // (user-secrets or the host's secret store); without it no admin account is created.
    var adminPassword = builder.Configuration["Seed:AdminPassword"]
        ?? (app.Environment.IsDevelopment() ? DbInitializer.DevelopmentAdminPassword : null);
    await DbInitializer.SeedAsync(context, adminPassword, app.Logger);
}

// Demo providers, listings and a renter. Development uses the passwords in the README; a hosted demo gets them only
// when Seed:DemoPassword is set, and then every demo account uses that private password.
var demoPassword = builder.Configuration["Seed:DemoPassword"];
if (app.Environment.IsDevelopment())
{
    await DemoDataSeeder.SeedAsync(app.Services);
}
else if (!string.IsNullOrWhiteSpace(demoPassword))
{
    await DemoDataSeeder.SeedAsync(app.Services, demoPassword);
}

// Configure the HTTP request pipeline.
// Unhandled exceptions become ProblemDetails: in Development the developer exception page emits ProblemDetails
// JSON (with exception details) for non-HTML clients; elsewhere UseExceptionHandler emits a generic 500.
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}
else
{
    app.UseExceptionHandler();
    // The default HSTS value is 30 days. You may want to change this for production scenarios, see https://aka.ms/aspnetcore-hsts.
    app.UseHsts();
}

// Security headers on every response (see SecurityHeaders for what each one does).
app.UseMiddleware<SecurityHeaders>();

// Body-less error responses (401/403 from JWT auth, unmatched routes, 405) get a ProblemDetails body too.
app.UseStatusCodePages();

app.UseHttpsRedirection();

app.UseRouting();
app.UseCors("AllowAngularClient");
app.UseClientApp();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = file =>
    {
        // index.html names the current build's files, so browsers must re-check it after every deployment.
        if (file.Context.Request.Path == ClientApp.IndexPath)
        {
            file.Context.Response.Headers.CacheControl = "no-cache";
        }
    }
});
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();

app.MapControllers();

app.Run();

/// <summary>Exposed so the integration tests can host the API with WebApplicationFactory.</summary>
public partial class Program;
