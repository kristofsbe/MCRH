using Mcrh.Functions.Configuration;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;
using Microsoft.Azure.Functions.Worker;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

var options = McrhOptions.FromEnvironment();
options.Validate();
var dataverseMode = options.ResolveDataverseMode();
var storageConnectionString = Environment.GetEnvironmentVariable("AzureWebJobsStorage");
var host = new HostBuilder()
    .ConfigureFunctionsWorkerDefaults()
    .ConfigureServices(services =>
    {
      services.AddApplicationInsightsTelemetryWorkerService();
      services.ConfigureFunctionsApplicationInsights();
      // The Application Insights SDK only keeps Warning and above by default; keep Information too.
      services.Configure<LoggerFilterOptions>(filters =>
      {
        var defaultRule = filters.Rules.FirstOrDefault(rule => rule.ProviderName == "Microsoft.Extensions.Logging.ApplicationInsights.ApplicationInsightsLoggerProvider");
        if (defaultRule is not null) filters.Rules.Remove(defaultRule);
      });
      // Singletons hold these clients, so recycle connections to pick up DNS changes.
      services.AddHttpClient("dataverse", client => client.Timeout = TimeSpan.FromSeconds(60))
          .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) });
      services.AddSingleton(options);
      services.AddSingleton<IClock, SystemClock>();
      services.AddSingleton<IIdempotencyStore>(provider =>
      {
        if (McrhOptions.IsConfigured(storageConnectionString))
          return new TableIdempotencyStore(storageConnectionString!);
        provider.GetRequiredService<ILoggerFactory>().CreateLogger("Mcrh.Functions.Startup")
            .LogWarning("AzureWebJobsStorage is absent or placeholder-only; simulator idempotency is process-local.");
        return new InMemoryIdempotencyStore();
      });
      services.AddSingleton<ISimulatorDataRepository, JsonSimulatorDataRepository>();
      services.AddSingleton<SimulationEngine>();
      services.AddSingleton<IDataverseClient>(provider =>
      {
        if (dataverseMode is not DataverseConfigurationMode.LocalInMemory)
          return new DataverseWebApiClient(provider.GetRequiredService<IHttpClientFactory>().CreateClient("dataverse"), options);
        provider.GetRequiredService<ILoggerFactory>().CreateLogger("Mcrh.Functions.Startup")
              .LogWarning("Explicit local-development mode selected; using the process-local Dataverse adapter.");
        return new InMemoryDataverseClient();
      });
      services.AddHttpClient<IFnoClient, HttpFnoClient>(client => client.Timeout = TimeSpan.FromSeconds(30))
          .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) });
      services.AddSingleton<IntakeService>();
      services.AddSingleton<FnoSimulatorService>();
      services.AddSingleton<IntegrationProcessor>();
      services.AddSingleton<IntegrationDispatcher>();
    })
    .Build();

host.Run();
