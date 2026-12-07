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
var dataverseMode = options.ResolveDataverseMode();
var storageConnectionString = Environment.GetEnvironmentVariable("AzureWebJobsStorage");
var host = new HostBuilder()
    .ConfigureFunctionsWorkerDefaults()
    .ConfigureServices(services =>
    {
      services.AddApplicationInsightsTelemetryWorkerService();
      services.ConfigureFunctionsApplicationInsights();
      services.AddHttpClient("dataverse");
      services.AddSingleton(options);
      services.AddSingleton<IClock, SystemClock>();
      services.AddSingleton<McrhTelemetry>();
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
      services.AddHttpClient<IFnoClient, HttpFnoClient>(client => client.Timeout = TimeSpan.FromSeconds(30));
      services.AddSingleton<IntakeService>();
      services.AddSingleton<FnoSimulatorService>();
      services.AddSingleton<IntegrationProcessor>();
      services.AddSingleton<IntegrationDispatcher>();
    })
    .Build();

host.Run();
