using Mcrh.Functions.Configuration;

namespace Mcrh.Functions.Tests;

public sealed class McrhOptionsTests
{
  [Fact]
  public void App_registration_configuration_requires_url_tenant_client_and_secret()
  {
    var options = AppRegistration();

    Assert.Equal(DataverseConfigurationMode.AppRegistration, options.ResolveDataverseMode());
  }

  [Fact]
  public void Managed_identity_is_an_additive_secretless_path()
  {
    var options = new McrhOptions
    {
      DataverseUrl = "https://placeholder.example.test",
      ClientId = "managed-identity-client-placeholder",
      IsAzureHosted = true,
    };

    Assert.Equal(DataverseConfigurationMode.ManagedIdentity, options.ResolveDataverseMode());
  }

  [Fact]
  public void Empty_configuration_uses_memory_only_in_explicit_non_azure_development()
  {
    var options = new McrhOptions { EnvironmentName = "Development" };

    Assert.True(options.IsExplicitLocalDevelopment);
    Assert.Equal(DataverseConfigurationMode.LocalInMemory, options.ResolveDataverseMode());
  }

  [Theory]
  [InlineData(null, false)]
  [InlineData("Production", false)]
  [InlineData("Development", true)]
  public void Empty_configuration_fails_closed_outside_explicit_local_development(string? environmentName, bool isAzureHosted)
  {
    var options = new McrhOptions
    {
      EnvironmentName = environmentName,
      IsAzureHosted = isAzureHosted,
    };

    var exception = Assert.Throws<InvalidOperationException>(() => options.ResolveDataverseMode());
    Assert.Contains("required outside explicit local development", exception.Message, StringComparison.Ordinal);
  }

  [Fact]
  public void Azure_development_label_cannot_enable_the_in_memory_adapter()
  {
    var options = new McrhOptions
    {
      EnvironmentName = "Development",
      IsAzureHosted = true,
    };

    Assert.False(options.IsExplicitLocalDevelopment);
    Assert.Throws<InvalidOperationException>(() => options.ResolveDataverseMode());
  }

  public static TheoryData<McrhOptions> InconsistentConfigurations => new()
  {
    new McrhOptions { EnvironmentName = "Development", DataverseUrl = "https://placeholder.example.test" },
    new McrhOptions { EnvironmentName = "Development", ClientId = "client-placeholder" },
    new McrhOptions { EnvironmentName = "Development", DataverseUrl = "http://placeholder.example.test", ClientId = "client-placeholder" },
    new McrhOptions { EnvironmentName = "Development", DataverseUrl = "https://placeholder.example.test", ClientId = "client-placeholder", ClientSecret = "placeholder-without-tenant" },
    new McrhOptions { EnvironmentName = "Development", DataverseUrl = "https://placeholder.example.test", TenantId = "tenant-without-secret", ClientId = "client-placeholder" },
    new McrhOptions { EnvironmentName = "Development", DataverseUrl = "https://<environment-host>.example.test", TenantId = "<tenant>", ClientId = "<client>", ClientSecret = "<secret>" },
  };

  [Theory]
  [MemberData(nameof(InconsistentConfigurations))]
  public void Partial_malformed_or_placeholder_configuration_fails_even_in_local_development(McrhOptions options)
  {
    var exception = Assert.Throws<InvalidOperationException>(() => options.ResolveDataverseMode());
    Assert.Contains("incomplete or inconsistent", exception.Message, StringComparison.Ordinal);
  }

  private static McrhOptions AppRegistration() => new()
  {
    DataverseUrl = "https://placeholder.example.test",
    TenantId = "tenant-placeholder",
    ClientId = "client-placeholder",
    ClientSecret = "placeholder-secret",
    IsAzureHosted = true,
  };
}
