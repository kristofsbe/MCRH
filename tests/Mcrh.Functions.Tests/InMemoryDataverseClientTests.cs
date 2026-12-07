using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;

namespace Mcrh.Functions.Tests;

/// <summary>The local outbox must behave like the Dataverse one, or the e2e test proves nothing.</summary>
public sealed class InMemoryDataverseClientTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 14, 9, 0, 0, TimeSpan.Zero);
  private static readonly DateTimeOffset NeverStale = DateTimeOffset.MinValue;

  [Fact]
  public async Task Creating_a_complaint_writes_one_pending_outbox_row()
  {
    var client = new InMemoryDataverseClient();
    await client.CreateComplaintAsync(Complaint("idem-1"), CancellationToken.None);

    var item = Assert.Single(await client.ClaimDueIntegrationRequestsAsync(Now, NeverStale, 10, CancellationToken.None));

    Assert.Equal("QC-20260714-AAAA0001-ENRICH", item.RequestReference);
    Assert.Equal(1, item.Attempt);
    Assert.StartsWith("mcrh:enrich-product-batch:", item.IdempotencyKey, StringComparison.Ordinal);
    Assert.Equal(("BE01", "PUMP-MX400", "BATCH-260421"), (item.LegalEntity, item.ItemNumber, item.BatchNumber));
  }

  [Fact]
  public async Task A_duplicate_submission_does_not_create_a_second_complaint_or_request()
  {
    var client = new InMemoryDataverseClient();
    await client.CreateComplaintAsync(Complaint("idem-1"), CancellationToken.None);

    var duplicate = await client.CreateComplaintAsync(Complaint("idem-1") with { ComplaintReference = "QC-OTHER" }, CancellationToken.None);

    Assert.True(duplicate.Duplicate);
    Assert.Equal("QC-20260714-AAAA0001", duplicate.ComplaintReference);
    Assert.Single(await client.ClaimDueIntegrationRequestsAsync(Now, NeverStale, 10, CancellationToken.None));
  }

  [Fact]
  public async Task A_claimed_request_is_not_claimed_again_until_its_claim_goes_stale()
  {
    var client = new InMemoryDataverseClient();
    await client.CreateComplaintAsync(Complaint("idem-1"), CancellationToken.None);
    await client.ClaimDueIntegrationRequestsAsync(Now, NeverStale, 10, CancellationToken.None);

    Assert.Empty(await client.ClaimDueIntegrationRequestsAsync(Now.AddSeconds(10), Now.AddSeconds(-290), 10, CancellationToken.None));
    var reclaimed = Assert.Single(await client.ClaimDueIntegrationRequestsAsync(Now.AddMinutes(6), Now.AddMinutes(1), 10, CancellationToken.None));
    Assert.Equal(2, reclaimed.Attempt);
  }

  [Fact]
  public async Task A_retryable_failure_waits_for_its_next_attempt_time()
  {
    var client = new InMemoryDataverseClient();
    await client.CreateComplaintAsync(Complaint("idem-1"), CancellationToken.None);
    var item = Assert.Single(await client.ClaimDueIntegrationRequestsAsync(Now, NeverStale, 10, CancellationToken.None));

    await client.RecordIntegrationFailureAsync(Failure(item, retryable: true, next: Now.AddSeconds(30)), CancellationToken.None);

    Assert.Empty(await client.ClaimDueIntegrationRequestsAsync(Now.AddSeconds(29), NeverStale, 10, CancellationToken.None));
    Assert.Equal(2, Assert.Single(await client.ClaimDueIntegrationRequestsAsync(Now.AddSeconds(30), NeverStale, 10, CancellationToken.None)).Attempt);
  }

  [Fact]
  public async Task A_permanent_failure_is_visible_on_the_complaint_and_never_retried()
  {
    var client = new InMemoryDataverseClient();
    await client.CreateComplaintAsync(Complaint("idem-1"), CancellationToken.None);
    var item = Assert.Single(await client.ClaimDueIntegrationRequestsAsync(Now, NeverStale, 10, CancellationToken.None));

    await client.RecordIntegrationFailureAsync(Failure(item, retryable: false, next: null), CancellationToken.None);

    Assert.Empty(await client.ClaimDueIntegrationRequestsAsync(Now.AddDays(1), Now.AddDays(1), 10, CancellationToken.None));
    var status = await client.GetComplaintStatusAsync("QC-20260714-AAAA0001", CancellationToken.None);
    Assert.Equal(IntegrationState.Failed, status!.IntegrationState);
    Assert.Equal("Synthetic failure.", status.LastError);
    Assert.Null(status.Product);
  }

  [Fact]
  public async Task Completing_links_the_snapshots_to_the_complaint()
  {
    var client = new InMemoryDataverseClient();
    var data = new StubSimulatorDataRepository();
    await client.CreateComplaintAsync(Complaint("idem-1"), CancellationToken.None);
    var item = Assert.Single(await client.ClaimDueIntegrationRequestsAsync(Now, NeverStale, 10, CancellationToken.None));

    await client.CompleteEnrichmentAsync(item, data.Product!, data.Batch, Now.AddSeconds(1), CancellationToken.None);

    var status = await client.GetComplaintStatusAsync("qc-20260714-aaaa0001", CancellationToken.None);
    Assert.Equal(IntegrationState.Complete, status!.IntegrationState);
    Assert.Equal(1, status.Attempts);
    Assert.Equal("MX400 Process Pump", status.Product!.ProductName);
    Assert.Equal("InvestigationRequired", status.Batch!.QualityStatus);
    Assert.Equal(Now.AddSeconds(1), status.SnapshotRetrievedAtUtc);
  }

  private static ComplaintCreateModel Complaint(string idempotencyKey) => new(
      "QC-20260714-AAAA0001", "Synthetic Reporter", "synthetic.reporter@example.test", null, "BE01", "PUMP-MX400", null, "BATCH-260421",
      "Synthetic description.", PerceivedSeverity.Major, null, true, "/", "correlation-1", idempotencyKey);

  private static IntegrationFailure Failure(IntegrationWorkItem item, bool retryable, DateTimeOffset? next) => new(
      item.RequestReference, item.IdempotencyKey, item.CorrelationId, FailureCategory.TransientPlatform, retryable, 503,
      "Synthetic failure.", Now, item.Attempt, next);
}
