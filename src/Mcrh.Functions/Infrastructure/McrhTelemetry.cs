using System.Diagnostics;
using System.Diagnostics.Metrics;
using Mcrh.Functions.Contracts;

namespace Mcrh.Functions.Infrastructure;

public sealed class McrhTelemetry
{
  public const string SourceName = "Mcrh.Functions";
  private readonly Meter meter = new(SourceName, "1.0.0");
  private readonly Counter<long> requestCounter;
  private readonly Counter<long> failureCounter;
  private readonly Counter<long> reconciliationCounter;

  public McrhTelemetry()
  {
    requestCounter = meter.CreateCounter<long>("mcrh.requests");
    failureCounter = meter.CreateCounter<long>("mcrh.integration.failures");
    reconciliationCounter = meter.CreateCounter<long>("mcrh.reconciliation.items");
  }

  public static ActivitySource Activities { get; } = new(SourceName, "1.0.0");

  public void RecordRequest(string operation, string outcome) =>
      requestCounter.Add(1, new KeyValuePair<string, object?>("mcrh.operation", operation), new KeyValuePair<string, object?>("mcrh.outcome", outcome));

  public void RecordFailure(string operation, FailureCategory category, bool retryable) =>
      failureCounter.Add(1,
          new KeyValuePair<string, object?>("mcrh.operation", operation),
          new KeyValuePair<string, object?>("mcrh.failure.category", category.ToString()),
          new KeyValuePair<string, object?>("mcrh.failure.retryable", retryable));

  public void RecordReconciliation(string outcome) =>
      reconciliationCounter.Add(1, new KeyValuePair<string, object?>("mcrh.outcome", outcome));
}
