using System.Text.Json;
using Azure.Storage.Queues.Models;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Microsoft.Azure.Functions.Worker;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Functions;

public sealed class BackgroundFunctions
{
  private readonly IntegrationProcessor processor;
  private readonly ReconciliationService reconciliation;
  private readonly ILogger<BackgroundFunctions> logger;

  public BackgroundFunctions(IntegrationProcessor processor, ReconciliationService reconciliation, ILogger<BackgroundFunctions> logger)
  {
    this.processor = processor;
    this.reconciliation = reconciliation;
    this.logger = logger;
  }

  [Function("processIntegrationRequest")]
  public async Task ProcessIntegrationRequestAsync(
      [QueueTrigger("mcrh-integration-requests", Connection = "AzureWebJobsStorage")] QueueMessage message,
      CancellationToken cancellationToken)
  {
    IntegrationWorkItem? item;
    try { item = JsonSerializer.Deserialize<IntegrationWorkItem>(message.Body.ToString(), McrhJson.Options); }
    catch (JsonException)
    {
      logger.LogError("Discarding a permanently invalid integration queue message. No payload content or exception detail was logged.");
      return;
    }
    if (item is null || string.IsNullOrWhiteSpace(item.RequestReference) || string.IsNullOrWhiteSpace(item.CorrelationId) || string.IsNullOrWhiteSpace(item.IdempotencyKey))
    {
      logger.LogError("Discarding a permanently invalid integration queue message with missing routing fields. No payload content was logged.");
      return;
    }
    await processor.ProcessAsync(item with { Attempt = Math.Max(item.Attempt, checked((int)message.DequeueCount)) }, cancellationToken);
  }

  [Function("reconcileIntegrationRequests")]
  public async Task ReconcileIntegrationRequestsAsync(
      [TimerTrigger("0 */5 * * * *", RunOnStartup = false)] TimerInfo timer,
      CancellationToken cancellationToken)
  {
    var processed = await reconciliation.ReconcileAsync(cancellationToken);
    logger.LogInformation("Integration reconciliation completed. ProcessedCount={ProcessedCount} IsPastDue={IsPastDue}", processed, timer.IsPastDue);
  }
}
