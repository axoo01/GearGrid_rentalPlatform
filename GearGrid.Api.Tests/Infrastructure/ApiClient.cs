using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using GearGrid.DTOs.Auth;
using OtpNet;

namespace GearGrid.Api.Tests.Infrastructure;

/// <summary>Small helpers so each test reads as the steps a user takes.</summary>
public sealed class ApiClient
{
    private readonly ApiFactory _factory;
    private readonly HttpClient _http;

    public ApiClient(ApiFactory factory)
    {
        _factory = factory;
        _http = factory.CreateClient();
    }

    public Task<HttpResponseMessage> PostAsync(string url, object? body = null, string? token = null) =>
        SendAsync(HttpMethod.Post, url, body, token);

    public Task<HttpResponseMessage> GetAsync(string url, string? token = null) =>
        SendAsync(HttpMethod.Get, url, null, token);

    public async Task<HttpResponseMessage> SendAsync(HttpMethod method, string url, object? body, string? token)
    {
        using var request = new HttpRequestMessage(method, url);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        return await _http.SendAsync(request);
    }

    public async Task<LoginResponse> LoginAsync(TestUser user)
    {
        var response = await PostAsync("/api/auth/login", new { email = user.Email, password = user.Password });
        return await ReadAsync<LoginResponse>(response, HttpStatusCode.OK);
    }

    /// <summary>The 6-digit code an authenticator app would show right now on the API's clock.</summary>
    public string CodeFor(string manualEntryKey, TimeSpan offset = default) =>
        new Totp(Base32Encoding.ToBytes(manualEntryKey.Replace(" ", "")))
            .ComputeTotp(_factory.Time.GetUtcNow().UtcDateTime + offset);

    /// <summary>Moves the API clock to the start of the next 30-second step, so a fresh code is due.</summary>
    public void NextCodeWindow()
    {
        var now = _factory.Time.GetUtcNow();
        var secondsIntoStep = now.ToUnixTimeSeconds() % 30;
        _factory.Time.Advance(TimeSpan.FromSeconds(30 - secondsIntoStep));
    }

    /// <summary>Signs in an Admin or Provider for the first time: password → setup → enable.</summary>
    public async Task<EnrolledUser> EnrollAsync(TestUser user)
    {
        var login = await LoginAsync(user);
        Assert.Equal(LoginStatus.MfaSetupRequired, login.Status);

        var setup = await ReadAsync<MfaSetupResponse>(await PostAsync("/api/auth/mfa/setup", token: login.MfaToken), HttpStatusCode.OK);
        var enabled = await ReadAsync<MfaEnabledResponse>(
            await PostAsync("/api/auth/mfa/enable", new { code = CodeFor(setup.ManualEntryKey) }, login.MfaToken),
            HttpStatusCode.OK);

        return new EnrolledUser(user, setup.ManualEntryKey, enabled.RecoveryCodes, enabled.Auth.Token);
    }

    /// <summary>Full sign-in with an authenticator code, in a fresh code window.</summary>
    public async Task<string> SignInWithCodeAsync(EnrolledUser enrolled)
    {
        NextCodeWindow();
        var login = await LoginAsync(enrolled.User);
        Assert.Equal(LoginStatus.MfaRequired, login.Status);
        var verified = await ReadAsync<LoginResponse>(
            await PostAsync("/api/auth/mfa/verify", new { code = CodeFor(enrolled.Secret) }, login.MfaToken),
            HttpStatusCode.OK);
        return verified.Auth!.Token;
    }

    public static async Task<T> ReadAsync<T>(HttpResponseMessage response, HttpStatusCode expected)
    {
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"Expected {(int)expected}, got {(int)response.StatusCode}: {body}");
        return JsonSerializer.Deserialize<T>(body, JsonSerializerOptions.Web)!;
    }

    public static async Task<JsonElement> ProblemAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"Expected {(int)expected}, got {(int)response.StatusCode}: {body}");
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        return JsonDocument.Parse(body).RootElement;
    }
}

public sealed record EnrolledUser(TestUser User, string Secret, IReadOnlyList<string> RecoveryCodes, string SessionToken);
