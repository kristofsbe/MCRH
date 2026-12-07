using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mcrh.Functions.Tests;

public sealed class IntegrationProcessorTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 13, 22, 30, 0, TimeSpan.Zero);

  [Fact]
  public async Task Fetches_product_and_batch_and_completes_the_request_with_both_snapshots()
  {
    var dataverse = new RecordingDataverseClient();
    var outcome = await CreateProcessor(dataverse, new StubFnoClient()).ProcessAsync(WorkItem(), CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Completed, outcome);
    var completion = Assert.Single(dataverse.Completions);
    Assert.Equal("PUMP-MX400", completion.Product.ItemNumber);
    Assert.Equal("BATCH-260421", completion.Batch!.BatchNumber);
    Assert.Equal(Now, completion.CompletedAtUtc);
    Assert.Empty(dataverse.Failures);
  }

  [Fact]
  public async Task Without_a_batch_number_only_the_product_is_fetched()
  {
    var dataverse = new RecordingDataverseClient();
    var fno = new StubFnoClient();

    await CreateProcessor(dataverse, fno).ProcessAsync(WorkItem() with { BatchNumber = null }, CancellationToken.None);

    Assert.Equal(0, fno.BatchCalls);
    Assert.Null(Assert.Single(dataverse.Completions).Batch);
  }

  [Fact]
  public async Task Throttling_schedules_a_retry_no_sooner_than_retry_after()
  {
    var dataverse = new RecordingDataverseClient();
    var fno = new StubFnoClient();
    fno.ProductFailures.Enqueue(new PlatformException(FailureCategory.Throttling, true, 429, "F&O throttled the request.", retryAfterSeconds: 120));

    var outcome = await CreateProcessor(dataverse, fno).ProcessAsync(WorkItem(), CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.RetryScheduled, outcome);
    var failure = Assert.Single(dataverse.Failures);
    Assert.True(failure.Retryable);
    Assert.Equal(429, failure.HttpStatus);
    Assert.Equal(Now.AddSeconds(120), failure.NextAttemptAtUtc);
    Assert.Empty(dataverse.Completions);
  }

  [Theory]
  [InlineData(1, 30)]
  [InlineData(2, 60)]
  [InlineData(3, 120)]
  [InlineData(10, 900)]
  public async Task Transient_failures_back_off_exponentially_up_to_fifteen_minutes(int attempt, int expectedDelaySeconds)
  {
    var dataverse = new RecordingDataverseClient();
    var fno = new StubFnoClient();
    fno.ProductFailures.Enqueue(new PlatformException(FailureCategory.TransientPlatform, true, 503, "Server error."));

    await CreateProcessor(dataverse, fno, maxAttempts: 20).ProcessAsync(WorkItem() with { Attempt = attempt }, CancellationToken.None);

    Assert.Equal(Now.AddSeconds(expectedDelaySeconds), Assert.Single(dataverse.Failures).NextAttemptAtUtc);
  }

  [Fact]
  public async Task Not_found_is_permanent_and_fails_the_request()
  {
    var dataverse = new RecordingDataverseClient();

    var outcome = await CreateProcessor(dataverse, new StubFnoClient()).ProcessAsync(WorkItem() with { ItemNumber = "UNKNOWN-ITEM" }, CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Failed, outcome);
    var failure = Assert.Single(dataverse.Failures);
    Assert.False(failure.Retryable);
    Assert.Equal(FailureCategory.NotFound, failure.Category);
    Assert.Null(failure.NextAttemptAtUtc);
  }

  [Fact]
  public async Task A_retryable_failure_on_the_last_attempt_fails_the_request()
  {
    var dataverse = new RecordingDataverseClient();
    var fno = new StubFnoClient();
    fno.ProductFailures.Enqueue(new PlatformException(FailureCategory.TransientPlatform, true, 503, "The F&O API returned a server error."));

    var outcome = await CreateProcessor(dataverse, fno, maxAttempts: 5).ProcessAsync(WorkItem() with { Attempt = 5 }, CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Failed, outcome);
    var failure = Assert.Single(dataverse.Failures);
    Assert.False(failure.Retryable);
    Assert.Equal("The F&O API returned a server error. Gave up after 5 attempts.", failure.SafeMessage);
  }

  [Fact]
  public async Task Unsupported_operations_fail_without_calling_fno()
  {
    var dataverse = new RecordingDataverseClient();
    var fno = new StubFnoClient();

    var outcome = await CreateProcessor(dataverse, fno).ProcessAsync(WorkItem() with { Operation = IntegrationOperation.CreateReplacementOrder }, CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Failed, outcome);
    Assert.Equal(0, fno.ProductCalls);
    Assert.Equal(FailureCategory.PermanentContract, Assert.Single(dataverse.Failures).Category);
  }

  [Fact]
  public async Task A_throttled_Dataverse_write_back_is_retried_like_any_other_retryable_failure()
  {
    var dataverse = new RecordingDataverseClient
    {
      CompleteException = new PlatformException(FailureCategory.Throttling, true, 429, "Dataverse throttled the request."),
    };

    var outcome = await CreateProcessor(dataverse, new StubFnoClient()).ProcessAsync(WorkItem(), CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.RetryScheduled, outcome);
    Assert.True(Assert.Single(dataverse.Failures).Retryable);
  }

  [Fact]
  public async Task An_unexpected_exception_fails_the_request_instead_of_retrying_forever()
  {
    var dataverse = new RecordingDataverseClient { CompleteException = new InvalidOperationException("bug") };

    var outcome = await CreateProcessor(dataverse, new StubFnoClient()).ProcessAsync(WorkItem(), CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Failed, outcome);
    var failure = Assert.Single(dataverse.Failures);
    Assert.Equal((FailureCategory.Unknown, false), (failure.Category, failure.Retryable));
    Assert.DoesNotContain("bug", failure.SafeMessage, StringComparison.Ordinal);
  }

  [Fact]
  public async Task A_superseded_attempt_records_nothing()
  {
    var dataverse = new RecordingDataverseClient { Superseded = true };

    var outcome = await CreateProcessor(dataverse, new StubFnoClient()).ProcessAsync(WorkItem(), CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Superseded, outcome);
    Assert.Empty(dataverse.Failures);
  }

  internal static IntegrationWorkItem WorkItem() => new(
      "QC-20260713-ABCDEF12-ENRICH",
      IntegrationOperation.EnrichProductBatch,
      "correlation-worker-001",
      "worker-key-001",
      "BE01",
      "PUMP-MX400",
      "BATCH-260421",
      "SERIAL-MX400-001",
      1);

  private static IntegrationProcessor CreateProcessor(RecordingDataverseClient dataverse, StubFnoClient fno, int maxAttempts = 5) => new(
      dataverse,
      fno,
      new McrhOptions { RetryBaseSeconds = 30, MaxIntegrationAttempts = maxAttempts },
      new FakeClock(Now),
      NullLogger<IntegrationProcessor>.Instance);
}
