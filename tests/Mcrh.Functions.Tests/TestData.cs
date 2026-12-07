using System.Text.Json;
using Mcrh.Functions.Contracts;

namespace Mcrh.Functions.Tests;

internal static class TestData
{
  internal static readonly DateTimeOffset RequestedAtUtc =
      new(2026, 7, 13, 20, 0, 0, TimeSpan.Zero);

  internal static PublicComplaintRequest ValidComplaint() => new(
      ReporterName: "Synthetic Reporter",
      ReporterEmail: "synthetic.reporter@example.test",
      Company: "Synthetic Manufacturing",
      LegalEntity: "BE01",
      ItemNumber: "PUMP-MX400",
      SerialNumber: "SERIAL-MX400-001",
      BatchNumber: "BATCH-260421",
      Description: "A synthetic pump seal failed during the local demonstration.",
      PerceivedSeverity: PerceivedSeverity.Major,
      CustomerImpact: "Synthetic production line paused.",
      ConsentAccepted: true,
      SourcePage: "/support/quality");

  internal static QualityInvestigationCommand ValidInvestigation() => new(
      ComplaintReference: "QC-DEMO-CRITICAL",
      ItemNumber: "PUMP-MX400",
      BatchNumber: "BATCH-260421",
      SerialNumber: "SERIAL-MX400-001",
      Reason: "Investigate the synthetic seal failure.",
      RequestedAtUtc: RequestedAtUtc);

  internal static ReplacementOrderCommand ValidReplacement() => new(
      ComplaintReference: "QC-DEMO-CRITICAL",
      ItemNumber: "PUMP-MX400",
      Quantity: 1,
      CustomerAccountNumber: "SYNTH-CUST-001",
      ShipToCountryCode: "BE",
      RequestedAtUtc: RequestedAtUtc);

  internal static SimulatedEventRequest ValidEvent()
  {
    using var document = JsonDocument.Parse("""{"batchNumber":"BATCH-260421"}""");
    return new(
        ExternalEventId: "EVT-DEMO-001",
        EventType: "BatchStatusChanged",
        LegalEntity: "BE01",
        OccurredAtUtc: RequestedAtUtc,
        Payload: document.RootElement.Clone());
  }
}
