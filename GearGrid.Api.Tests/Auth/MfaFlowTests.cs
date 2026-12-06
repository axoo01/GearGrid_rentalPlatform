using System.Net;
using GearGrid.Api.Tests.Infrastructure;
using GearGrid.DTOs.Auth;
using GearGrid.Services.Auth;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace GearGrid.Api.Tests.Auth;

/// <summary>Sign-in with authenticator-app MFA, end to end through the real API.</summary>
public sealed class MfaFlowTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;
    private readonly ApiClient _api;

    public MfaFlowTests(ApiFactory factory)
    {
        _factory = factory;
        _api = new ApiClient(factory);
    }

    [Fact]
    public async Task Renter_registers_and_is_signed_in_without_mfa()
    {
        var response = await _api.PostAsync("/api/auth/register", new
        {
            fullName = "Aline Renter",
            email = $"aline.{Guid.NewGuid():N}@tests.local",
            phoneNumber = "0788123456",
            password = "Correct-Horse-1",
            role = "Renter"
        });

        var result = await ApiClient.ReadAsync<LoginResponse>(response, HttpStatusCode.Created);
        Assert.Equal(LoginStatus.Authenticated, result.Status);
        Assert.Null(result.MfaToken);

        var me = await ApiClient.ReadAsync<CurrentUserDto>(await _api.GetAsync("/api/auth/me", result.Auth!.Token), HttpStatusCode.OK);
        Assert.False(me.TwoFactorEnabled);
        Assert.False(me.TwoFactorRequired);
    }

    [Fact]
    public async Task Provider_registration_requires_mfa_setup_and_the_setup_token_cannot_use_the_api()
    {
        var response = await _api.PostAsync("/api/auth/register", new
        {
            fullName = "Eric Provider",
            email = $"eric.{Guid.NewGuid():N}@tests.local",
            phoneNumber = "0788654321",
            password = "Correct-Horse-1",
            role = "Provider"
        });

        var result = await ApiClient.ReadAsync<LoginResponse>(response, HttpStatusCode.Created);
        Assert.Equal(LoginStatus.MfaSetupRequired, result.Status);
        Assert.Null(result.Auth);
        Assert.False(string.IsNullOrEmpty(result.MfaToken));

        // The setup token has a different audience: normal endpoints reject it.
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.GetAsync("/api/provider/company", result.MfaToken)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.GetAsync("/api/auth/me", result.MfaToken)).StatusCode);
    }

    [Fact]
    public async Task Admin_must_set_up_mfa_before_getting_a_session()
    {
        var admin = await _factory.CreateUserAsync("Admin");

        var login = await _api.LoginAsync(admin);
        Assert.Equal(LoginStatus.MfaSetupRequired, login.Status);
        Assert.Null(login.Auth);
    }

    [Fact]
    public async Task Setup_returns_a_qr_code_and_enabling_returns_recovery_codes_and_a_working_session()
    {
        var provider = await _factory.CreateUserAsync("Provider");
        var login = await _api.LoginAsync(provider);

        var setup = await ApiClient.ReadAsync<MfaSetupResponse>(await _api.PostAsync("/api/auth/mfa/setup", token: login.MfaToken), HttpStatusCode.OK);
        Assert.StartsWith("data:image/png;base64,", setup.QrCodeDataUri);
        Assert.StartsWith("otpauth://totp/GearGrid", setup.OtpAuthUri);
        Assert.Contains(Uri.EscapeDataString(provider.Email), setup.OtpAuthUri);

        var enabled = await ApiClient.ReadAsync<MfaEnabledResponse>(
            await _api.PostAsync("/api/auth/mfa/enable", new { code = _api.CodeFor(setup.ManualEntryKey) }, login.MfaToken),
            HttpStatusCode.OK);

        Assert.Equal(10, enabled.RecoveryCodes.Count);
        Assert.Equal(10, enabled.RecoveryCodes.Distinct().Count());
        Assert.All(enabled.RecoveryCodes, code => Assert.Matches("^[A-Z2-9]{5}-[A-Z2-9]{5}$", code));
        Assert.True(enabled.Auth.TwoFactorEnabled);

        var me = await ApiClient.ReadAsync<CurrentUserDto>(await _api.GetAsync("/api/auth/me", enabled.Auth.Token), HttpStatusCode.OK);
        Assert.True(me.TwoFactorEnabled);
        Assert.True(me.TwoFactorRequired);
        Assert.Equal(10, me.RecoveryCodesLeft);
    }

    [Fact]
    public async Task The_secret_is_encrypted_and_recovery_codes_are_hashed_in_the_database()
    {
        var enrolled = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));

        var stored = await _factory.WithDbAsync(async db => new
        {
            User = await db.Users.SingleAsync(user => user.UserId == enrolled.User.UserId),
            Hashes = await db.RecoveryCodes.Where(code => code.UserId == enrolled.User.UserId).Select(code => code.CodeHash).ToListAsync()
        });

        var plainSecret = enrolled.Secret.Replace(" ", "");
        Assert.NotNull(stored.User.TotpSecretProtected);
        Assert.DoesNotContain(plainSecret, stored.User.TotpSecretProtected);
        Assert.Equal(10, stored.Hashes.Count);
        Assert.All(enrolled.RecoveryCodes, code => Assert.DoesNotContain(stored.Hashes, hash => hash.Contains(code.Replace("-", ""))));
    }

    [Fact]
    public async Task Once_enabled_login_asks_for_a_code_and_the_code_gives_a_session()
    {
        var enrolled = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));

        var token = await _api.SignInWithCodeAsync(enrolled);

        Assert.Equal(HttpStatusCode.OK, (await _api.GetAsync("/api/auth/me", token)).StatusCode);
    }

    [Fact]
    public async Task The_login_mfa_token_cannot_call_normal_endpoints()
    {
        var enrolled = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        var login = await _api.LoginAsync(enrolled.User);

        Assert.Equal(LoginStatus.MfaRequired, login.Status);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.GetAsync("/api/provider/equipment", login.MfaToken)).StatusCode);
    }

    [Fact]
    public async Task A_wrong_code_is_rejected_with_a_field_error()
    {
        var enrolled = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();
        var login = await _api.LoginAsync(enrolled.User);

        var wrong = _api.CodeFor(enrolled.Secret) == "000000" ? "111111" : "000000";
        var problem = await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/mfa/verify", new { code = wrong }, login.MfaToken), HttpStatusCode.BadRequest);

        Assert.True(problem.GetProperty("errors").TryGetProperty("code", out _));
    }

    [Fact]
    public async Task A_code_can_only_be_used_once()
    {
        var enrolled = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();
        var code = _api.CodeFor(enrolled.Secret);

        var first = await _api.LoginAsync(enrolled.User);
        Assert.Equal(HttpStatusCode.OK, (await _api.PostAsync("/api/auth/mfa/verify", new { code }, first.MfaToken)).StatusCode);

        var second = await _api.LoginAsync(enrolled.User);
        Assert.Equal(HttpStatusCode.BadRequest, (await _api.PostAsync("/api/auth/mfa/verify", new { code }, second.MfaToken)).StatusCode);
    }

    [Fact]
    public async Task Codes_allow_one_step_of_clock_drift_but_not_two()
    {
        var enrolled = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();
        _api.NextCodeWindow();
        _api.NextCodeWindow();

        // Two steps old (about a minute): too old.
        var tooOld = await _api.LoginAsync(enrolled.User);
        var tooOldCode = _api.CodeFor(enrolled.Secret, TimeSpan.FromSeconds(-60));
        Assert.Equal(HttpStatusCode.BadRequest, (await _api.PostAsync("/api/auth/mfa/verify", new { code = tooOldCode }, tooOld.MfaToken)).StatusCode);

        // One step old: accepted (phone clock slightly behind).
        var drifted = await _api.LoginAsync(enrolled.User);
        var driftedCode = _api.CodeFor(enrolled.Secret, TimeSpan.FromSeconds(-30));
        Assert.Equal(HttpStatusCode.OK, (await _api.PostAsync("/api/auth/mfa/verify", new { code = driftedCode }, drifted.MfaToken)).StatusCode);
    }

    [Fact]
    public async Task A_recovery_code_signs_in_once_and_is_then_used_up()
    {
        var enrolled = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        var recoveryCode = enrolled.RecoveryCodes[3].ToLowerInvariant().Replace("-", " "); // case and separators don't matter

        var first = await _api.LoginAsync(enrolled.User);
        var signedIn = await ApiClient.ReadAsync<LoginResponse>(
            await _api.PostAsync("/api/auth/mfa/verify", new { recoveryCode }, first.MfaToken), HttpStatusCode.OK);
        Assert.Equal(LoginStatus.Authenticated, signedIn.Status);

        var second = await _api.LoginAsync(enrolled.User);
        var reused = await ApiClient.ProblemAsync(await _api.PostAsync("/api/auth/mfa/verify", new { recoveryCode }, second.MfaToken), HttpStatusCode.BadRequest);
        Assert.True(reused.GetProperty("errors").TryGetProperty("recoveryCode", out _));

        var me = await ApiClient.ReadAsync<CurrentUserDto>(await _api.GetAsync("/api/auth/me", signedIn.Auth!.Token), HttpStatusCode.OK);
        Assert.Equal(9, me.RecoveryCodesLeft);
    }

    [Fact]
    public async Task An_admin_or_provider_session_without_mfa_is_rejected()
    {
        // Defence in depth: even a correctly signed token is refused if an MFA role signed in with password only.
        var admin = await _factory.CreateUserAsync("Admin");
        var passwordOnlyToken = await _factory.WithServiceAsync<AuthTokenService, string>(async (tokens, services) =>
        {
            var db = services.GetRequiredService<GearGrid.Data.ApplicationDbContext>();
            var user = await db.Users.SingleAsync(candidate => candidate.UserId == admin.UserId);
            return tokens.CreateSession(user, AuthConstants.PasswordMethod).Token;
        });

        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.GetAsync("/api/admin/stats", passwordOnlyToken)).StatusCode);
    }

    [Fact]
    public async Task An_enrolled_admin_can_use_admin_endpoints()
    {
        var admin = await _api.EnrollAsync(await _factory.CreateUserAsync("Admin"));

        Assert.Equal(HttpStatusCode.OK, (await _api.GetAsync("/api/admin/stats", admin.SessionToken)).StatusCode);
    }

    [Fact]
    public async Task Admin_mfa_reset_signs_the_user_out_and_asks_for_setup_again()
    {
        var admin = await _api.EnrollAsync(await _factory.CreateUserAsync("Admin"));
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));

        var reset = await _api.PostAsync($"/api/admin/users/{provider.User.UserId}/mfa/reset", token: admin.SessionToken);
        Assert.Equal(HttpStatusCode.NoContent, reset.StatusCode);

        // The provider's existing session has the old security stamp: rejected.
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.GetAsync("/api/auth/me", provider.SessionToken)).StatusCode);

        var login = await _api.LoginAsync(provider.User);
        Assert.Equal(LoginStatus.MfaSetupRequired, login.Status);
    }

    [Fact]
    public async Task A_renter_can_turn_mfa_on_and_off()
    {
        var renter = await _factory.CreateUserAsync("Renter");
        var session = (await _api.LoginAsync(renter)).Auth!.Token;

        var setup = await ApiClient.ReadAsync<MfaSetupResponse>(await _api.PostAsync("/api/auth/mfa/setup", token: session), HttpStatusCode.OK);
        var enabled = await ApiClient.ReadAsync<MfaEnabledResponse>(
            await _api.PostAsync("/api/auth/mfa/enable", new { code = _api.CodeFor(setup.ManualEntryKey) }, session), HttpStatusCode.OK);

        // Turning MFA on signs out other sessions, including the one used to turn it on.
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.GetAsync("/api/auth/me", session)).StatusCode);
        Assert.Equal(LoginStatus.MfaRequired, (await _api.LoginAsync(renter)).Status);

        _api.NextCodeWindow();
        var disabled = await ApiClient.ReadAsync<AuthResponse>(
            await _api.PostAsync("/api/auth/mfa/disable", new { password = renter.Password, code = _api.CodeFor(setup.ManualEntryKey) }, enabled.Auth.Token),
            HttpStatusCode.OK);

        Assert.False(disabled.TwoFactorEnabled);
        Assert.Equal(LoginStatus.Authenticated, (await _api.LoginAsync(renter)).Status);
    }

    [Fact]
    public async Task A_provider_cannot_turn_mfa_off()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();

        var response = await _api.PostAsync("/api/auth/mfa/disable",
            new { password = provider.User.Password, code = _api.CodeFor(provider.Secret) }, provider.SessionToken);

        await ApiClient.ProblemAsync(response, HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task New_recovery_codes_replace_the_old_ones()
    {
        var provider = await _api.EnrollAsync(await _factory.CreateUserAsync("Provider"));
        _api.NextCodeWindow();

        var fresh = await ApiClient.ReadAsync<RecoveryCodesResponse>(
            await _api.PostAsync("/api/auth/mfa/recovery-codes", new { code = _api.CodeFor(provider.Secret) }, provider.SessionToken),
            HttpStatusCode.OK);
        Assert.Equal(10, fresh.RecoveryCodes.Count);

        var login = await _api.LoginAsync(provider.User);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await _api.PostAsync("/api/auth/mfa/verify", new { recoveryCode = provider.RecoveryCodes[0] }, login.MfaToken)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await _api.PostAsync("/api/auth/mfa/verify", new { recoveryCode = fresh.RecoveryCodes[0] }, login.MfaToken)).StatusCode);
    }
}
