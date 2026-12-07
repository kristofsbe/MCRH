using Mcrh.Functions.Contracts;

namespace Mcrh.Functions.Dataverse;

/// <summary>
/// Everything the Functions need from Dataverse. The integration request table
/// (<c>mcrh_integrationrequest</c>) is used as an outbox: a row is written when a complaint
/// is created (by the async plug-in in Dataverse, by <see cref="InMemoryDataverseClient"/> locally),
/// claimed by the dispatcher, and completed or failed by the processor.
/// </summary>
public interface IDataverseClient
{
  Task<ComplaintCreateResult> CreateComplaintAsync(ComplaintCreateModel complaint, CancellationToken cancellationToken);

  /// <summary>
  /// Claims up to <paramref name="maxCount"/> requests that are Pending and due, or InProgress but
  /// last claimed before <paramref name="staleClaimBeforeUtc"/> (a worker died). Claiming sets the
  /// row to InProgress and increments the attempt count. Returns one work item per claimed row.
  /// </summary>
  Task<IReadOnlyList<IntegrationWorkItem>> ClaimDueIntegrationRequestsAsync(DateTimeOffset nowUtc, DateTimeOffset staleClaimBeforeUtc, int maxCount, CancellationToken cancellationToken);

  /// <summary>Writes the snapshots, links them to the complaint and marks the request Complete.</summary>
  Task CompleteEnrichmentAsync(IntegrationWorkItem item, ProductSnapshot product, BatchSnapshot? batch, DateTimeOffset completedAtUtc, CancellationToken cancellationToken);

  /// <summary>Records a failure row; the request goes back to Pending (retryable) or to Failed.</summary>
  Task RecordIntegrationFailureAsync(IntegrationFailure failure, CancellationToken cancellationToken);

  Task<ComplaintIntegrationStatus?> GetComplaintStatusAsync(string complaintReference, CancellationToken cancellationToken);
}
