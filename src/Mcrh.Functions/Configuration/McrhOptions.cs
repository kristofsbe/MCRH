namespace Mcrh.Functions.Configuration;

public enum DataverseConfigurationMode
{
  LocalInMemory,
  AppRegistration,
  ManagedIdentity,
}

public sealed record McrhOptions
{
  public string? DataverseUrl { get; init; }
  public string? TenantId { get; init; }
  public string? ClientId { get; init; }
  public string? ClientSecret { get; init; }
  public string DefaultLegalEntity { get; init; } = "BE01";
  public bool AllowSimulationModes { get; init; }
  public int SimulationDelayMilliseconds { get; init; } = 750;
  public int ReconciliationAgeMinutes { get; init; } = 10;
  public string? EnvironmentName { get; init; }
  public bool IsAzureHosted { get; init; }

  public static McrhOptions FromEnvironment() => new()
  {
    DataverseUrl = Read("MCRH_DATAVERSE_URL"),
    TenantId = Read("MCRH_TENANT_ID"),
    ClientId = Read("MCRH_CLIENT_ID"),
    ClientSecret = Read("MCRH_CLIENT_SECRET"),
    DefaultLegalEntity = Read("MCRH_DEFAULT_LEGAL_ENTITY") ?? "BE01",
    AllowSimulationModes = bool.TryParse(Read("MCRH_ALLOW_SIMULATION_MODES"), out var allowed) && allowed,
    EnvironmentName = Read("AZURE_FUNCTIONS_ENVIRONMENT") ?? Read("DOTNET_ENVIRONMENT"),
    IsAzureHosted = HasValue(Read("WEBSITE_INSTANCE_ID")) || HasValue(Read("WEBSITE_SITE_NAME")),
  };

  public DataverseConfigurationMode ResolveDataverseMode()
  {
    var hasAnySetting = HasValue(DataverseUrl) || HasValue(TenantId) || HasValue(ClientId) || HasValue(ClientSecret);
    if (!hasAnySetting)
    {
      if (IsExplicitLocalDevelopment)
        return DataverseConfigurationMode.LocalInMemory;
      throw new InvalidOperationException("Dataverse configuration is required outside explicit local development.");
    }

    if (!IsValidDataverseUrl(DataverseUrl) || !IsConfigured(ClientId))
      throw InvalidDataverseConfiguration();

    var hasTenant = IsConfigured(TenantId);
    var hasSecret = IsConfigured(ClientSecret);
    if (hasTenant && hasSecret)
      return DataverseConfigurationMode.AppRegistration;
    if (!HasValue(TenantId) && !HasValue(ClientSecret))
      return DataverseConfigurationMode.ManagedIdentity;
    throw InvalidDataverseConfiguration();
  }

  public bool IsExplicitLocalDevelopment =>
      !IsAzureHosted && string.Equals(EnvironmentName, "Development", StringComparison.OrdinalIgnoreCase);

  private static string? Read(string name) => Environment.GetEnvironmentVariable(name);

  internal static bool IsConfigured(string? value) =>
      !string.IsNullOrWhiteSpace(value) && !value.Contains('<', StringComparison.Ordinal);

  private static bool HasValue(string? value) => !string.IsNullOrWhiteSpace(value);

  private static bool IsValidDataverseUrl(string? value) =>
      IsConfigured(value) && Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps && string.IsNullOrEmpty(uri.Query) && string.IsNullOrEmpty(uri.Fragment);

  private static InvalidOperationException InvalidDataverseConfiguration() =>
      new("Dataverse configuration is incomplete or inconsistent. Configure URL/client ID with either tenant ID/client secret or managed identity, and use an HTTPS URL without query or fragment.");
}
