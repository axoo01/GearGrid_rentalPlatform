using GearGrid.Services.Auth;
using Microsoft.Extensions.Configuration;

namespace GearGrid.Api.Tests.Auth;

/// <summary>How the "AuthSecurity" settings bind from configuration.</summary>
public sealed class AuthSecurityOptionsTests
{
    [Fact]
    public void Configured_mfa_roles_replace_the_defaults()
    {
        var options = Bind(new Dictionary<string, string?> { ["AuthSecurity:MfaRequiredRoles:0"] = "Admin" });

        Assert.True(options.IsMfaRequired("Admin"));
        Assert.False(options.IsMfaRequired("Provider"));
    }

    [Fact]
    public void Without_configuration_admins_and_providers_must_use_mfa()
    {
        var options = Bind(new Dictionary<string, string?>());

        Assert.True(options.IsMfaRequired("Admin"));
        Assert.True(options.IsMfaRequired("provider"));
        Assert.False(options.IsMfaRequired("Renter"));
    }

    private static AuthSecurityOptions Bind(Dictionary<string, string?> settings) =>
        new ConfigurationBuilder().AddInMemoryCollection(settings).Build()
            .GetSection(AuthSecurityOptions.SectionName).Get<AuthSecurityOptions>() ?? new AuthSecurityOptions();
}
