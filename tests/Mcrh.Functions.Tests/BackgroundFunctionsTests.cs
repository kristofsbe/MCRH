using System.Text.Json;
using Azure.Storage.Queues.Models;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Functions;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mcrh.Functions.Tests;

public sealed class BackgroundFunctionsTests
{
  [Fact]
  public async Task Queue_dequeue_count_advances_the_persisted_attempt_number()
  {
    var dataverse = new RecordingDataverseClient();
    var clock = new FakeClock(new DateTimeOffset(2026, 7, 14, 0, 30, 0, TimeSpan.Zero));
    var telemetry = new McrhTelemetry();
    var processor = new IntegrationProcessor(
        dataverse,
        new StubSimulatorDataRepository(),
        new SimulationEngine(new McrhOptions { AllowSimulationModes = true }),
        clock,
        telemetry,
        NullLogger<IntegrationProcessor>.Instance);
    var reconciliation = new ReconciliationService(
        dataverse,
        processor,
        new McrhOptions(),
        clock,
        telemetry,
        NullLogger<ReconciliationService>.Instance);
    var functions = new BackgroundFunctions(processor, reconciliation, NullLogger<BackgroundFunctions>.Instance);
    var body = BinaryData.FromString(JsonSerializer.Serialize(IntegrationProcessorTests.WorkItem(), McrhJson.Options));
    var message = QueuesModelFactory.QueueMessage("message-id", "receipt", body, 3, clock.UtcNow, clock.UtcNow.AddDays(1), clock.UtcNow);

    await functions.ProcessIntegrationRequestAsync(message, CancellationToken.None);

    Assert.Equal(3, Assert.Single(dataverse.Starts).Attempt);
    Assert.Equal(3, Assert.Single(dataverse.Completions).Attempt);
  }
}
