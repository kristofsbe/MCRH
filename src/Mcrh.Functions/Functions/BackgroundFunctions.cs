using System.Text.Json;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Microsoft.Azure.Functions.Worker;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Functions;

public sealed class BackgroundFunctions
{
  public const string QueueName = "mcrh-integration-requests";

  private readonly IntegrationDispatcher dispatcher;
  private readonly IntegrationProcessor processor;
  private readonly ILogger<BackgroundFunctions> logger;

  public BackgroundFunctions(IntegrationDispatcher dispatcher, IntegrationProcessor processor, ILogger<BackgroundFunctions> logger)
  {
    this.dispatcher = dispatcher;
    this.processor = processor;
    this.logger = logger;
  }

  /// <summary>Polls the outbox on MCRH_DISPATCH_SCHEDULE and enqueues one message per claimed request.</summary>
  [Function("dispatchIntegrationRequests")]
  [QueueOutput(QueueName, Connection = "AzureWebJobsStorage")]
  public async Task<string[]> DispatchIntegrationRequestsAsync(
      [TimerTrigger("%MCRH_DISPATCH_SCHEDULE%")] TimerInfo timer,
      CancellationToken cancellationToken)
  {
    var items = await dispatcher.ClaimDueAsync(cancellationToken);
    return items.Select(item => JsonSerializer.Serialize(item, McrhJson.Options)).ToArray();
  }

  [Function("processIntegrationRequest")]
  public async Task ProcessIntegrationRequestAsync(
      [QueueTrigger(QueueName, Connection = "AzureWebJobsStorage")] string message,
      CancellationToken cancellationToken)
  {
    IntegrationWorkItem? item;
    try { item = JsonSerializer.Deserialize<IntegrationWorkItem>(message, McrhJson.Options); }
    catch (JsonException) { item = null; }

    if (item is null || string.IsNullOrWhiteSpace(item.IdempotencyKey) || string.IsNullOrWhiteSpace(item.CorrelationId))
    {
      logger.LogError("Discarding an invalid integration queue message.");
      return;
    }

    // Classified failures are recorded on the request and retried by the dispatcher.
    // Anything else (e.g. Dataverse unreachable while recording) throws, so the queue retries the
    // message and the stale-claim rule picks the request up again if that also fails.
    await processor.ProcessAsync(item, cancellationToken);
  }
}
