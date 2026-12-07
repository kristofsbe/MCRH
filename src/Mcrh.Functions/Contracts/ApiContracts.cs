using System.Text.Json;
using System.Text.Json.Serialization;

namespace Mcrh.Functions.Contracts;

[JsonConverter(typeof(JsonStringEnumConverter<PerceivedSeverity>))]
public enum PerceivedSeverity { Minor, Moderate, Major, Severe }

public enum SimulationMode
{
  Success,
  NotFound,
  Throttled,
  Delayed,
  TransientFailure,
  PermanentFailure,
  Duplicate,
}

public sealed record PublicComplaintRequest(
    string? ReporterName,
    string? ReporterEmail,
    string? Company,
    string? LegalEntity,
    string? ItemNumber,
    string? SerialNumber,
    string? BatchNumber,
    string? Description,
    PerceivedSeverity? PerceivedSeverity,
    string? CustomerImpact,
    bool? ConsentAccepted,
    string? SourcePage);

public sealed record PublicComplaintAccepted(
    string ComplaintReference,
    string CorrelationId,
    DateTimeOffset AcceptedAtUtc);

public sealed record ProductSnapshot(
    string LegalEntity,
    string ItemNumber,
    string ProductName,
    string ProductFamily,
    string LifecycleState,
    DateTimeOffset ModifiedAtUtc);

public sealed record BatchSnapshot(
    string LegalEntity,
    string ItemNumber,
    string BatchNumber,
    string? ProductionOrderNumber,
    DateOnly ManufacturingDate,
    string QualityStatus,
    string? SalesOrderNumber,
    string? CustomerAccountNumber);

public sealed record TraceabilityNode(string NodeId, string NodeType, string Label);

public sealed record TraceabilityEdge(string SourceNodeId, string TargetNodeId, string Relationship);

public sealed record TraceabilityResponse(
    string LegalEntity,
    string SerialNumber,
    IReadOnlyList<TraceabilityNode> Nodes,
    IReadOnlyList<TraceabilityEdge> Edges,
    DateTimeOffset RetrievedAtUtc);

public sealed record QualityInvestigationCommand(
    string? ComplaintReference,
    string? ItemNumber,
    string? BatchNumber,
    string? SerialNumber,
    string? Reason,
    DateTimeOffset? RequestedAtUtc);

public sealed record ReplacementOrderCommand(
    string? ComplaintReference,
    string? ItemNumber,
    decimal? Quantity,
    string? CustomerAccountNumber,
    string? ShipToCountryCode,
    DateTimeOffset? RequestedAtUtc);

public sealed record CommandAccepted(
    string ExternalReference,
    string CorrelationId,
    string State,
    DateTimeOffset AcceptedAtUtc);

public sealed record SimulatedEventRequest(
    string? ExternalEventId,
    string? EventType,
    string? LegalEntity,
    DateTimeOffset? OccurredAtUtc,
    JsonElement? Payload);

public sealed record EventAccepted(
    string ExternalEventId,
    string CorrelationId,
    DateTimeOffset AcceptedAtUtc);

public sealed record ProblemDetails(
    string Type,
    string Title,
    int Status,
    string Code,
    string CorrelationId,
    string? Detail = null,
    int? RetryAfterSeconds = null);
