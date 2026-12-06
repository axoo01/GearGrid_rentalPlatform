using System.Security.Claims;
using GearGrid.Data;
using GearGrid.DTOs.Auth;
using GearGrid.Models;
using GearGrid.Services.Auth;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace GearGrid.Controllers;

/// <summary>
/// Sign-in with authenticator-app MFA (TOTP). Login is one or two steps:
/// password → session (renters without MFA), or password → MFA token → 6-digit code → session.
/// Admins and Providers must use MFA; without it, login returns a setup token instead of a session.
/// </summary>
[Route("api/[controller]")]
[ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status429TooManyRequests)]
public sealed class AuthController : ApiControllerBase
{
    private const string InvalidCredentials = "Invalid email or password.";

    private readonly ApplicationDbContext _context;
    private readonly AuthTokenService _tokens;
    private readonly TotpService _totp;
    private readonly RecoveryCodeService _recoveryCodes;
    private readonly LoginGuard _guard;
    private readonly AuthSecurityOptions _options;
    private readonly SecurityEvents _security;
    private readonly PasswordHasher<User> _passwordHasher = new();

    public AuthController(
        ApplicationDbContext context,
        AuthTokenService tokens,
        TotpService totp,
        RecoveryCodeService recoveryCodes,
        LoginGuard guard,
        IOptions<AuthSecurityOptions> options,
        SecurityEvents security)
    {
        _context = context;
        _tokens = tokens;
        _totp = totp;
        _recoveryCodes = recoveryCodes;
        _guard = guard;
        _options = options.Value;
        _security = security;
    }

    /// <summary>
    /// Creates a Renter or Provider account. Renters are signed in straight away (201 + session);
    /// Providers get <c>MfaSetupRequired</c> and must add an authenticator app before their first session.
    /// </summary>
    [HttpPost("register")]
    [EnableRateLimiting(AuthConstants.AuthRateLimitPolicy)]
    [ProducesResponseType(typeof(LoginResponse), StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<LoginResponse>> Register(RegisterRequest request, CancellationToken cancellationToken)
    {
        var normalizedEmail = NormalizeEmail(request.Email);
        var emailExists = await _context.Users
            .AnyAsync(user => user.Email.ToLower() == normalizedEmail, cancellationToken);

        if (emailExists)
        {
            return ConflictProblem("An account with this email already exists.");
        }

        var user = new User
        {
            FullName = request.FullName.Trim(),
            Email = normalizedEmail,
            PhoneNumber = request.PhoneNumber.Trim(),
            Role = request.Role
        };
        user.PasswordHash = _passwordHasher.HashPassword(user, request.Password);

        _context.Users.Add(user);
        try
        {
            await _context.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (IsUniqueConstraintViolation(exception))
        {
            return ConflictProblem("An account with this email already exists.");
        }

        _security.Registered(user.UserId, user.Role);
        var next = NextStepAfterPassword(user);
        if (next.Status == LoginStatus.Authenticated)
        {
            _security.SignedIn(user.UserId, AuthConstants.PasswordMethod);
        }

        return CreatedAtAction(nameof(Me), null, next);
    }

    /// <summary>
    /// Step 1: email and password. Returns a session, or an MFA token for step 2 (<c>MfaRequired</c>) or for
    /// setup (<c>MfaSetupRequired</c>). Five wrong passwords or codes in a row lock the account (423).
    /// </summary>
    [HttpPost("login")]
    [EnableRateLimiting(AuthConstants.AuthRateLimitPolicy)]
    [ProducesResponseType(typeof(LoginResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status423Locked)]
    public async Task<ActionResult<LoginResponse>> Login(LoginRequest request, CancellationToken cancellationToken)
    {
        var normalizedEmail = NormalizeEmail(request.Email);
        var user = await _context.Users
            .SingleOrDefaultAsync(candidate => candidate.Email.ToLower() == normalizedEmail, cancellationToken);

        if (user is null)
        {
            _security.UnknownAccount();
            return UnauthorizedProblem(InvalidCredentials);
        }

        // Checked before the password, so a locked account can't be used to keep guessing.
        if (_guard.LockedMinutesLeft(user) is { } minutesLeft)
        {
            _security.LockedAttempt(user.UserId);
            return LockedProblem(minutesLeft);
        }

        if (_passwordHasher.VerifyHashedPassword(user, user.PasswordHash, request.Password) == PasswordVerificationResult.Failed)
        {
            var locked = _guard.RegisterFailure(user);
            await _context.SaveChangesAsync(cancellationToken);
            _security.WrongPassword(user.UserId);
            if (locked)
            {
                _security.AccountLocked(user.UserId, _options.LockoutMinutes);
                return LockedProblem(_options.LockoutMinutes);
            }

            return UnauthorizedProblem(InvalidCredentials);
        }

        var next = NextStepAfterPassword(user);
        if (next.Status == LoginStatus.Authenticated)
        {
            _guard.RegisterSuccess(user);
            _security.SignedIn(user.UserId, AuthConstants.PasswordMethod);
        }

        // MFA steps keep the failure count: wrong codes after a right password still count towards lockout.
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(next);
    }

    /// <summary>Step 2: a 6-digit code from the authenticator app, or one recovery code. Needs the MFA login token.</summary>
    [HttpPost("mfa/verify")]
    [EnableRateLimiting(AuthConstants.AuthRateLimitPolicy)]
    [Authorize(AuthenticationSchemes = AuthConstants.MfaPendingScheme)]
    [ProducesResponseType(typeof(LoginResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status423Locked)]
    public async Task<ActionResult<LoginResponse>> VerifyMfa(MfaVerifyRequest request, CancellationToken cancellationToken)
    {
        if (User.FindFirstValue(AuthConstants.MfaPurposeClaim) != AuthConstants.LoginPurpose)
        {
            return UnauthorizedProblem("Sign in with your password first.");
        }

        var user = await FindCurrentUserAsync(cancellationToken);
        if (user is null || !user.TwoFactorEnabled || user.TotpSecretProtected is null)
        {
            return UnauthorizedProblem("Sign in with your password first.");
        }

        if (_guard.LockedMinutesLeft(user) is { } minutesLeft)
        {
            _security.LockedAttempt(user.UserId);
            return LockedProblem(minutesLeft);
        }

        var usingRecoveryCode = !string.IsNullOrWhiteSpace(request.RecoveryCode);
        if (!usingRecoveryCode && TotpService.NormalizeCode(request.Code) is null)
        {
            return FieldProblem("code", "Enter the 6-digit code from your authenticator app.");
        }

        bool accepted;
        if (usingRecoveryCode)
        {
            accepted = await _recoveryCodes.TryRedeemAsync(user, request.RecoveryCode, cancellationToken);
        }
        else
        {
            accepted = _totp.TryVerify(_totp.Unprotect(user.TotpSecretProtected), request.Code, user.TotpLastUsedTimeStep, out var step);
            if (accepted)
            {
                user.TotpLastUsedTimeStep = step;
            }
        }

        if (!accepted)
        {
            var locked = _guard.RegisterFailure(user);
            await _context.SaveChangesAsync(cancellationToken);
            _security.WrongMfaCode(user.UserId, usingRecoveryCode ? "recovery code" : "authenticator code");
            if (locked)
            {
                _security.AccountLocked(user.UserId, _options.LockoutMinutes);
                return LockedProblem(_options.LockoutMinutes);
            }

            return usingRecoveryCode
                ? FieldProblem("recoveryCode", "That recovery code isn't valid or has already been used.")
                : FieldProblem("code", "That code isn't valid. Codes change every 30 seconds; try the current one.");
        }

        _guard.RegisterSuccess(user);
        await _context.SaveChangesAsync(cancellationToken);
        if (usingRecoveryCode)
        {
            _security.RecoveryCodeUsed(user.UserId);
        }

        _security.SignedIn(user.UserId, usingRecoveryCode ? "password + recovery code" : "password + authenticator code");
        return Ok(_tokens.Authenticated(user, AuthConstants.MfaMethod));
    }

    /// <summary>
    /// Starts adding an authenticator app: returns a QR code and a key to type in. Works with a session
    /// (renters turning MFA on) or with the setup token from login. Calling it again replaces the unconfirmed key.
    /// </summary>
    [HttpPost("mfa/setup")]
    [Authorize(AuthenticationSchemes = AuthConstants.SessionOrMfaSetupSchemes)]
    [ProducesResponseType(typeof(MfaSetupResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<MfaSetupResponse>> SetupMfa(CancellationToken cancellationToken)
    {
        var user = await FindSessionOrSetupUserAsync(cancellationToken);
        if (user is null)
        {
            return UnauthorizedProblem("Sign in with your password first.");
        }

        if (user.TwoFactorEnabled)
        {
            return ConflictProblem("Two-step verification is already on.");
        }

        var secret = _totp.GenerateSecret();
        user.TotpSecretProtected = _totp.Protect(secret);
        user.TotpLastUsedTimeStep = null;
        await _context.SaveChangesAsync(cancellationToken);

        var uri = TotpService.BuildOtpAuthUri(user.Email, secret);
        return Ok(new MfaSetupResponse
        {
            QrCodeDataUri = TotpService.RenderQrCodeDataUri(uri),
            ManualEntryKey = TotpService.FormatForManualEntry(secret),
            OtpAuthUri = uri
        });
    }

    /// <summary>
    /// Confirms the app with its first code and turns MFA on. Returns the recovery codes (shown once) and a new
    /// session. Other sessions of this user are signed out.
    /// </summary>
    [HttpPost("mfa/enable")]
    [EnableRateLimiting(AuthConstants.AuthRateLimitPolicy)]
    [Authorize(AuthenticationSchemes = AuthConstants.SessionOrMfaSetupSchemes)]
    [ProducesResponseType(typeof(MfaEnabledResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status423Locked)]
    public async Task<ActionResult<MfaEnabledResponse>> EnableMfa(MfaCodeRequest request, CancellationToken cancellationToken)
    {
        var user = await FindSessionOrSetupUserAsync(cancellationToken);
        if (user is null)
        {
            return UnauthorizedProblem("Sign in with your password first.");
        }

        if (user.TwoFactorEnabled)
        {
            return ConflictProblem("Two-step verification is already on.");
        }

        if (user.TotpSecretProtected is null)
        {
            return ConflictProblem("Start setup first to get a QR code.");
        }

        if (_guard.LockedMinutesLeft(user) is { } minutesLeft)
        {
            return LockedProblem(minutesLeft);
        }

        if (!_totp.TryVerify(_totp.Unprotect(user.TotpSecretProtected), request.Code, null, out var step))
        {
            var locked = _guard.RegisterFailure(user);
            await _context.SaveChangesAsync(cancellationToken);
            _security.WrongMfaCode(user.UserId, "setup code");
            if (locked)
            {
                _security.AccountLocked(user.UserId, _options.LockoutMinutes);
                return LockedProblem(_options.LockoutMinutes);
            }

            return FieldProblem("code", "That code doesn't match. Check the app shows GearGrid and enter the current code.");
        }

        user.TwoFactorEnabled = true;
        user.TotpLastUsedTimeStep = step;
        user.SecurityStamp = UserSecurity.NewStamp();
        _guard.RegisterSuccess(user);
        var codes = await _recoveryCodes.ReplaceCodesAsync(user, cancellationToken);
        await _context.SaveChangesAsync(cancellationToken);
        _security.MfaEnabled(user.UserId);

        return Ok(new MfaEnabledResponse
        {
            RecoveryCodes = codes,
            Auth = _tokens.CreateSession(user, AuthConstants.MfaMethod)
        });
    }

    /// <summary>
    /// Turns MFA off (Renters only; Admin and Provider accounts must keep it). Needs the password and a current
    /// code. Other sessions are signed out and a new session is returned.
    /// </summary>
    [HttpPost("mfa/disable")]
    [EnableRateLimiting(AuthConstants.AuthRateLimitPolicy)]
    [Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme)]
    [ProducesResponseType(typeof(AuthResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<AuthResponse>> DisableMfa(MfaDisableRequest request, CancellationToken cancellationToken)
    {
        var user = await FindCurrentUserAsync(cancellationToken);
        if (user is null)
        {
            return UnauthorizedProblem("Your session has ended. Sign in again.");
        }

        if (_options.IsMfaRequired(user.Role))
        {
            return Problem(detail: $"{user.Role} accounts must keep two-step verification on.", statusCode: StatusCodes.Status403Forbidden);
        }

        if (!user.TwoFactorEnabled || user.TotpSecretProtected is null)
        {
            return ConflictProblem("Two-step verification is already off.");
        }

        if (_passwordHasher.VerifyHashedPassword(user, user.PasswordHash, request.Password) == PasswordVerificationResult.Failed)
        {
            return FieldProblem("password", "That password isn't right.");
        }

        if (!_totp.TryVerify(_totp.Unprotect(user.TotpSecretProtected), request.Code, user.TotpLastUsedTimeStep, out _))
        {
            return FieldProblem("code", "That code isn't valid.");
        }

        UserSecurity.ClearMfa(user);
        _context.RecoveryCodes.RemoveRange(_context.RecoveryCodes.Where(code => code.UserId == user.UserId));
        await _context.SaveChangesAsync(cancellationToken);
        _security.MfaDisabled(user.UserId);

        return Ok(_tokens.CreateSession(user, AuthConstants.PasswordMethod));
    }

    /// <summary>Replaces the recovery codes (the old ones stop working). Needs a current authenticator code.</summary>
    [HttpPost("mfa/recovery-codes")]
    [EnableRateLimiting(AuthConstants.AuthRateLimitPolicy)]
    [Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme)]
    [ProducesResponseType(typeof(RecoveryCodesResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<RecoveryCodesResponse>> RegenerateRecoveryCodes(MfaCodeRequest request, CancellationToken cancellationToken)
    {
        var user = await FindCurrentUserAsync(cancellationToken);
        if (user is null)
        {
            return UnauthorizedProblem("Your session has ended. Sign in again.");
        }

        if (!user.TwoFactorEnabled || user.TotpSecretProtected is null)
        {
            return ConflictProblem("Turn on two-step verification first.");
        }

        if (!_totp.TryVerify(_totp.Unprotect(user.TotpSecretProtected), request.Code, user.TotpLastUsedTimeStep, out var step))
        {
            return FieldProblem("code", "That code isn't valid.");
        }

        user.TotpLastUsedTimeStep = step;
        var codes = await _recoveryCodes.ReplaceCodesAsync(user, cancellationToken);
        await _context.SaveChangesAsync(cancellationToken);
        _security.RecoveryCodesReplaced(user.UserId);

        return Ok(new RecoveryCodesResponse { RecoveryCodes = codes });
    }

    [HttpGet("me")]
    [Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme)]
    [ProducesResponseType(typeof(CurrentUserDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<CurrentUserDto>> Me(CancellationToken cancellationToken)
    {
        var user = await FindCurrentUserAsync(cancellationToken);
        if (user is null)
        {
            return UnauthorizedProblem("The token is missing required user claims.");
        }

        return Ok(new CurrentUserDto
        {
            UserId = user.UserId,
            FullName = user.FullName,
            Email = user.Email,
            Role = user.Role,
            TwoFactorEnabled = user.TwoFactorEnabled,
            TwoFactorRequired = _options.IsMfaRequired(user.Role),
            RecoveryCodesLeft = user.TwoFactorEnabled ? await _recoveryCodes.CountUnusedAsync(user.UserId, cancellationToken) : 0
        });
    }

    /// <summary>What a correct password leads to: a session, the code step, or (Admin/Provider) MFA setup.</summary>
    private LoginResponse NextStepAfterPassword(User user)
    {
        if (user.TwoFactorEnabled)
        {
            return _tokens.MfaRequired(user);
        }

        return _options.IsMfaRequired(user.Role)
            ? _tokens.MfaSetupRequired(user)
            : _tokens.Authenticated(user, AuthConstants.PasswordMethod);
    }

    private async Task<User?> FindCurrentUserAsync(CancellationToken cancellationToken)
    {
        return int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)
            ? await _context.Users.SingleOrDefaultAsync(user => user.UserId == userId, cancellationToken)
            : null;
    }

    /// <summary>The user behind a session token, or behind an MFA token issued for setup (not for the code step).</summary>
    private Task<User?> FindSessionOrSetupUserAsync(CancellationToken cancellationToken)
    {
        var purpose = User.FindFirstValue(AuthConstants.MfaPurposeClaim);
        return purpose is null or AuthConstants.SetupPurpose
            ? FindCurrentUserAsync(cancellationToken)
            : Task.FromResult<User?>(null);
    }

    private ObjectResult LockedProblem(int minutesLeft) =>
        Problem(detail: _guard.LockedMessage(minutesLeft), statusCode: StatusCodes.Status423Locked);

    private static string NormalizeEmail(string email) => email.Trim().ToLowerInvariant();

    private static bool IsUniqueConstraintViolation(DbUpdateException exception) =>
        exception.InnerException is Microsoft.Data.SqlClient.SqlException { Number: 2601 or 2627 };
}
