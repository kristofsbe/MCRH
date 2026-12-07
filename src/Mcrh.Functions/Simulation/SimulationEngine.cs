using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Simulation;

public interface IIdempotencyStore
{
  Task<bool> TryAddAsync(string operation, string key, string externalReference, CancellationToken cancellationToken);
  Task<string?> GetAsync(string operation, string key, CancellationToken cancellationToken);
}

public sealed class InMemoryIdempotencyStore : IIdempotencyStore
{
  private readonly ConcurrentDictionary<string, string> values = new(StringComparer.Ordinal);

  public Task<bool> TryAddAsync(string operation, string key, string externalReference, CancellationToken cancellationToken) =>
      Task.FromResult(values.TryAdd($"{operation}:{key}", externalReference));

  public Task<string?> GetAsync(string operation, string key, CancellationToken cancellationToken) =>
      Task.FromResult(values.TryGetValue($"{operation}:{key}", out var externalReference) ? externalReference : null);
}

public sealed record SimulatorFixtureSet(
    IReadOnlyList<ProductSnapshot> Products,
    IReadOnlyList<BatchSnapshot> Batches,
    IReadOnlyList<TraceabilityFixture> Traceability,
    IReadOnlyList<ProductKey>? ThrottledOnce = null);

/// <summary>Product whose first lookup per correlation ID returns 429, to demonstrate retry.</summary>
public sealed record ProductKey(string LegalEntity, string ItemNumber);

public sealed record TraceabilityFixture(
    string LegalEntity,
    string SerialNumber,
    IReadOnlyList<TraceabilityNode> Nodes,
    IReadOnlyList<TraceabilityEdge> Edges);

public interface ISimulatorDataRepository
{
  ProductSnapshot? GetProduct(string legalEntity, string itemNumber);
  BatchSnapshot? GetBatch(string legalEntity, string itemNumber, string batchNumber);
  TraceabilityFixture? GetTraceability(string legalEntity, string serialNumber);
  bool IsThrottledOnce(string legalEntity, string itemNumber);
}

public sealed class JsonSimulatorDataRepository : ISimulatorDataRepository
{
  private readonly SimulatorFixtureSet fixtures;

  public JsonSimulatorDataRepository(ILogger<JsonSimulatorDataRepository> logger)
  {
    var path = Path.Combine(AppContext.BaseDirectory, "simulator-fixtures.json");
    var fixtureOptions = new JsonSerializerOptions(McrhJson.Options) { UnmappedMemberHandling = JsonUnmappedMemberHandling.Skip };
    fixtures = JsonSerializer.Deserialize<SimulatorFixtureSet>(File.ReadAllText(path), fixtureOptions)
        ?? throw new InvalidOperationException("simulator-fixtures.json is empty.");
    logger.LogInformation("Loaded {ProductCount} synthetic products, {BatchCount} batches and {TraceCount} traceability fixtures.", fixtures.Products.Count, fixtures.Batches.Count, fixtures.Traceability.Count);
  }

  public ProductSnapshot? GetProduct(string legalEntity, string itemNumber) =>
      fixtures.Products.FirstOrDefault(x => x.LegalEntity == legalEntity && x.ItemNumber == itemNumber);

  public BatchSnapshot? GetBatch(string legalEntity, string itemNumber, string batchNumber) =>
      fixtures.Batches.FirstOrDefault(x => x.LegalEntity == legalEntity && x.ItemNumber == itemNumber && x.BatchNumber == batchNumber);

  public TraceabilityFixture? GetTraceability(string legalEntity, string serialNumber) =>
      fixtures.Traceability.FirstOrDefault(x => x.LegalEntity == legalEntity && x.SerialNumber == serialNumber);

  public bool IsThrottledOnce(string legalEntity, string itemNumber) =>
      fixtures.ThrottledOnce?.Any(x => x.LegalEntity == legalEntity && x.ItemNumber == itemNumber) == true;

}

public sealed class SimulationEngine
{
  private readonly McrhOptions options;

  public SimulationEngine(McrhOptions options) => this.options = options;

  public bool AllowsSimulationModes => options.AllowSimulationModes;

  public SimulationMode ParseAndValidate(string? raw)
  {
    if (string.IsNullOrWhiteSpace(raw)) return SimulationMode.Success;
    if (!options.AllowSimulationModes)
      throw new PlatformException(FailureCategory.PermanentContract, false, 400, "Simulation modes are disabled.");

    return raw switch
    {
      "success" => SimulationMode.Success,
      "not-found" => SimulationMode.NotFound,
      "throttled" => SimulationMode.Throttled,
      "delayed" => SimulationMode.Delayed,
      "transient-failure" => SimulationMode.TransientFailure,
      "permanent-failure" => SimulationMode.PermanentFailure,
      "duplicate" => SimulationMode.Duplicate,
      _ => throw new PlatformException(FailureCategory.Validation, false, 400, "The simulation mode is invalid."),
    };
  }

  public async Task ApplyBeforeResultAsync(SimulationMode mode, CancellationToken cancellationToken)
  {
    switch (mode)
    {
      case SimulationMode.NotFound:
        throw NotFound();
      case SimulationMode.Throttled:
        throw new PlatformException(FailureCategory.Throttling, true, 429, "The simulator is throttling this request.", 2);
      case SimulationMode.Delayed:
        await Task.Delay(options.SimulationDelayMilliseconds, cancellationToken);
        break;
      case SimulationMode.TransientFailure:
        throw new PlatformException(FailureCategory.TransientPlatform, true, 500, "A transient simulator failure occurred.");
      case SimulationMode.PermanentFailure:
        throw new PlatformException(FailureCategory.PermanentContract, false, 500, "The simulator rejected the request contract.");
    }
  }

  public static PlatformException NotFound() =>
      new(FailureCategory.NotFound, false, 404, "The requested synthetic record was not found.");

  public static string DeterministicReference(string prefix, string key)
  {
    var hash = SHA256.HashData(Encoding.UTF8.GetBytes(key));
    return $"{prefix}-{Convert.ToHexString(hash)[..12]}";
  }
}
