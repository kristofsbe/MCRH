using Mcrh.Functions.Contracts;
using DomainIdempotency = Mcrh.Domain.Idempotency;

namespace Mcrh.Functions.Dataverse;

/// <summary>
/// Process-local stand-in for Dataverse, used when no Dataverse settings are configured in
/// Development. It also does what the async <c>PublishComplaintIntegrationRequest</c> plug-in does
/// in Dataverse: creating a complaint writes a Pending integration request (the outbox row), with
/// the same idempotency key from <c>Mcrh.Domain</c>. Data is lost when the host restarts.
/// </summary>
public sealed class InMemoryDataverseClient : IDataverseClient
{
  private readonly object gate = new();
  private readonly Dictionary<string, ComplaintRow> complaintsByIdempotencyKey = new(StringComparer.Ordinal);
  private readonly Dictionary<string, ComplaintRow> complaintsByReference = new(StringComparer.OrdinalIgnoreCase);
  private readonly Dictionary<string, RequestRow> requests = new(StringComparer.Ordinal);
  private readonly List<IntegrationFailure> failures = [];

  public IReadOnlyList<IntegrationFailure> Failures { get { lock (gate) return failures.ToList(); } }

  public Task<ComplaintCreateResult> CreateComplaintAsync(ComplaintCreateModel complaint, CancellationToken cancellationToken)
  {
    lock (gate)
    {
      if (complaintsByIdempotencyKey.TryGetValue(complaint.IdempotencyKey, out var existing))
        return Task.FromResult(new ComplaintCreateResult(existing.Model.ComplaintReference, true));

      var row = new ComplaintRow(Guid.NewGuid(), complaint);
      complaintsByIdempotencyKey[complaint.IdempotencyKey] = row;
      complaintsByReference[complaint.ComplaintReference] = row;

      var key = DomainIdempotency.IntegrationRequestKey(row.Id, complaint.LegalEntity, complaint.ItemNumber, complaint.BatchNumber, complaint.SerialNumber);
      requests[key] = new RequestRow(complaint.ComplaintReference + "-ENRICH", key, row);
      return Task.FromResult(new ComplaintCreateResult(complaint.ComplaintReference, false));
    }
  }

  public Task<IReadOnlyList<IntegrationWorkItem>> ClaimDueIntegrationRequestsAsync(DateTimeOffset nowUtc, DateTimeOffset staleClaimBeforeUtc, int maxCount, int maxAttempts, CancellationToken cancellationToken)
  {
    lock (gate)
    {
      var due = requests.Values
          .Where(r => (r.State == IntegrationState.Pending && (r.NextAttemptAtUtc is null || r.NextAttemptAtUtc <= nowUtc))
                   || (r.State == IntegrationState.InProgress && r.LastAttemptAtUtc < staleClaimBeforeUtc))
          .OrderBy(r => r.NextAttemptAtUtc ?? DateTimeOffset.MinValue)
          .Take(maxCount)
          .ToList();

      var claimed = new List<IntegrationWorkItem>();
      foreach (var request in due)
      {
        if (request.Attempts >= maxAttempts)
        {
          request.SetState(IntegrationState.Failed);
          request.LastError = $"Gave up after {request.Attempts} attempts.";
          continue;
        }
        request.SetState(IntegrationState.InProgress);
        request.Attempts++;
        request.LastAttemptAtUtc = nowUtc;
        request.NextAttemptAtUtc = null;
        claimed.Add(request.ToWorkItem());
      }
      return Task.FromResult<IReadOnlyList<IntegrationWorkItem>>(claimed);
    }
  }

  public Task<bool> CompleteEnrichmentAsync(IntegrationWorkItem item, ProductSnapshot product, BatchSnapshot? batch, DateTimeOffset completedAtUtc, CancellationToken cancellationToken)
  {
    lock (gate)
    {
      if (CurrentRequest(item) is not { } request) return Task.FromResult(false);
      request.SetState(IntegrationState.Complete);
      request.LastError = null;
      request.Complaint.Product = product;
      request.Complaint.Batch = batch;
      request.Complaint.SnapshotRetrievedAtUtc = completedAtUtc;
      return Task.FromResult(true);
    }
  }

  public Task<bool> RecordIntegrationFailureAsync(IntegrationWorkItem item, IntegrationFailure failure, CancellationToken cancellationToken)
  {
    lock (gate)
    {
      if (CurrentRequest(item) is not { } request) return Task.FromResult(false);
      failures.Add(failure);
      request.SetState(failure.Retryable ? IntegrationState.Pending : IntegrationState.Failed);
      request.NextAttemptAtUtc = failure.NextAttemptAtUtc;
      request.LastError = failure.SafeMessage;
      return Task.FromResult(true);
    }
  }

  public Task<ComplaintIntegrationStatus?> GetComplaintStatusAsync(string complaintReference, CancellationToken cancellationToken)
  {
    lock (gate)
    {
      if (!complaintsByReference.TryGetValue(complaintReference, out var complaint))
        return Task.FromResult<ComplaintIntegrationStatus?>(null);
      var request = requests.Values.FirstOrDefault(r => r.Complaint == complaint);
      var model = complaint.Model;
      return Task.FromResult<ComplaintIntegrationStatus?>(new ComplaintIntegrationStatus(
          model.ComplaintReference, model.LegalEntity, model.ItemNumber, model.BatchNumber,
          complaint.IntegrationState, request?.Attempts ?? 0, request?.LastError, request?.NextAttemptAtUtc,
          complaint.Product, complaint.Batch, complaint.SnapshotRetrievedAtUtc));
    }
  }

  /// <summary>The request, if it is still InProgress at this item's attempt; null for a superseded attempt.</summary>
  private RequestRow? CurrentRequest(IntegrationWorkItem item) =>
      requests.TryGetValue(item.IdempotencyKey, out var request) && request.State == IntegrationState.InProgress && request.Attempts == item.Attempt
          ? request
          : null;

  private sealed class ComplaintRow(Guid id, ComplaintCreateModel model)
  {
    public Guid Id { get; } = id;
    public ComplaintCreateModel Model { get; } = model;
    public IntegrationState IntegrationState { get; set; } = IntegrationState.Pending;
    public ProductSnapshot? Product { get; set; }
    public BatchSnapshot? Batch { get; set; }
    public DateTimeOffset? SnapshotRetrievedAtUtc { get; set; }
  }

  private sealed class RequestRow(string reference, string idempotencyKey, ComplaintRow complaint)
  {
    public string Reference { get; } = reference;
    public string IdempotencyKey { get; } = idempotencyKey;
    public ComplaintRow Complaint { get; } = complaint;
    public IntegrationState State { get; private set; } = IntegrationState.Pending;
    public int Attempts { get; set; }
    public DateTimeOffset LastAttemptAtUtc { get; set; } = DateTimeOffset.MinValue;
    public DateTimeOffset? NextAttemptAtUtc { get; set; }
    public string? LastError { get; set; }

    /// <summary>The request and the complaint's integration state always change together.</summary>
    public void SetState(IntegrationState state)
    {
      State = state;
      Complaint.IntegrationState = state;
    }

    public IntegrationWorkItem ToWorkItem() => new(
        Reference, IntegrationOperation.EnrichProductBatch, Complaint.Model.CorrelationId, IdempotencyKey,
        Complaint.Model.LegalEntity, Complaint.Model.ItemNumber, Complaint.Model.BatchNumber, Complaint.Model.SerialNumber, Attempts);
  }
}
