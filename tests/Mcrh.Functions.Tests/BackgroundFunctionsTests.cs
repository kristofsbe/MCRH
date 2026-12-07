using System.Text.Json;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Functions;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mcrh.Functions.Tests;

public sealed class BackgroundFunctionsTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 14, 9, 0, 0, TimeSpan.Zero);

  [Fact]
  public async Task Dispatcher_claims_due_requests_and_emits_one_queue_message_each()
  {
    var dataverse = new RecordingDataverseClient { DueItems = [IntegrationProcessorTests.WorkItem(), IntegrationProcessorTests.WorkItem() with { IdempotencyKey = "worker-key-002" }] };
    var functions = Create(dataverse, new McrhOptions { StaleClaimSeconds = 300, DispatchBatchSize = 20 });

    var messages = await functions.DispatchIntegrationRequestsAsync(null!, CancellationToken.None);

    Assert.Equal((Now, Now.AddMinutes(-5), 20), dataverse.ClaimArguments);
    Assert.Equal(2, messages.Length);
    var first = JsonSerializer.Deserialize<Contracts.IntegrationWorkItem>(messages[0], McrhJson.Options);
    Assert.Equal(IntegrationProcessorTests.WorkItem(), first);
  }

  [Fact]
  public async Task Queue_worker_processes_a_valid_message()
  {
    var dataverse = new RecordingDataverseClient();
    var message = JsonSerializer.Serialize(IntegrationProcessorTests.WorkItem(), McrhJson.Options);

    await Create(dataverse, new McrhOptions()).ProcessIntegrationRequestAsync(message, CancellationToken.None);

    Assert.Single(dataverse.Completions);
  }

  [Theory]
  [InlineData("not json")]
  [InlineData("{}")]
  [InlineData("""{"requestReference":"R","operation":"enrichProductBatch","correlationId":"","idempotencyKey":"K","legalEntity":"BE01","itemNumber":"X","attempt":1}""")]
  public async Task Queue_worker_discards_invalid_messages_without_touching_dataverse(string message)
  {
    var dataverse = new RecordingDataverseClient();

    await Create(dataverse, new McrhOptions()).ProcessIntegrationRequestAsync(message, CancellationToken.None);

    Assert.Empty(dataverse.Completions);
    Assert.Empty(dataverse.Failures);
  }

  private static BackgroundFunctions Create(RecordingDataverseClient dataverse, McrhOptions options)
  {
    var clock = new FakeClock(Now);
    return new BackgroundFunctions(
        new IntegrationDispatcher(dataverse, options, clock, NullLogger<IntegrationDispatcher>.Instance),
        new IntegrationProcessor(dataverse, new StubFnoClient(), options, clock, new McrhTelemetry(), NullLogger<IntegrationProcessor>.Instance),
        NullLogger<BackgroundFunctions>.Instance);
  }
}
