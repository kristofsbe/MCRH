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
  public bool AllowSimulationModes { get; init; }
  public int SimulationDelayMilliseconds { get; init; } = 750;
  public string? FnoBaseUrl { get; init; }
  public string? FnoFunctionKey { get; init; }
  public int MaxIntegrationAttempts { get; init; } = 5;
  public int RetryBaseSeconds { get; init; } = 30;
  public int StaleClaimSeconds { get; init; } = 300;
  public int DispatchBatchSize { get; init; } = 20;
  public string? DispatchSchedule { get; init; }
  public string? EnvironmentName { get; init; }
  public bool IsAzureHosted { get; init; }

  public static McrhOptions FromEnvironment() => new()
  {
    DataverseUrl = Read("MCRH_DATAVERSE_URL"),
    TenantId = Read("MCRH_TENANT_ID"),
    ClientId = Read("MCRH_CLIENT_ID"),
    ClientSecret = Read("MCRH_CLIENT_SECRET"),
    AllowSimulationModes = bool.TryParse(Read("MCRH_ALLOW_SIMULATION_MODES"), out var allowed) && allowed,
    FnoBaseUrl = Read("MCRH_FNO_BASE_URL"),
    DispatchSchedule = Read("MCRH_DISPATCH_SCHEDULE"),
    FnoFunctionKey = Read("MCRH_FNO_FUNCTION_KEY"),
    MaxIntegrationAttempts = ReadInt("MCRH_INTEGRATION_MAX_ATTEMPTS", 5, 1, 20),
    RetryBaseSeconds = ReadInt("MCRH_RETRY_BASE_SECONDS", 30, 1, 3600),
    StaleClaimSeconds = ReadInt("MCRH_STALE_CLAIM_SECONDS", 300, 5, 86400),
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

  /// <summary>
  /// Fails at startup on settings the integration path cannot run without, instead of failing
  /// every request later. Dataverse settings are checked by <see cref="ResolveDataverseMode"/>.
  /// </summary>
  public void Validate()
  {
    ResolveDataverseMode();
    if (!Uri.TryCreate(FnoBaseUrl, UriKind.Absolute, out var fno) || (fno.Scheme != Uri.UriSchemeHttp && fno.Scheme != Uri.UriSchemeHttps))
      throw new InvalidOperationException("MCRH_FNO_BASE_URL must be an absolute http(s) URL.");
    if (!HasValue(DispatchSchedule))
      throw new InvalidOperationException("MCRH_DISPATCH_SCHEDULE must be set (an NCRONTAB expression).");
  }

  /// <summary>Empty values count as not set.</summary>
  private static string? Read(string name) => Environment.GetEnvironmentVariable(name) is { Length: > 0 } value && !string.IsNullOrWhiteSpace(value) ? value.Trim() : null;

  private static int ReadInt(string name, int fallback, int min, int max) =>
      int.TryParse(Read(name), out var value) ? Math.Clamp(value, min, max) : fallback;

  internal static bool IsConfigured(string? value) =>
      !string.IsNullOrWhiteSpace(value) && !value.Contains('<', StringComparison.Ordinal);

  private static bool HasValue(string? value) => !string.IsNullOrWhiteSpace(value);

  private static bool IsValidDataverseUrl(string? value) =>
      IsConfigured(value) && Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps && string.IsNullOrEmpty(uri.Query) && string.IsNullOrEmpty(uri.Fragment);

  private static InvalidOperationException InvalidDataverseConfiguration() =>
      new("Dataverse configuration is incomplete or inconsistent. Configure URL/client ID with either tenant ID/client secret or managed identity, and use an HTTPS URL without query or fragment.");
}
