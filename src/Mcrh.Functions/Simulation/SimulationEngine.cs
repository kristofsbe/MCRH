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

public sealed class SimulationException : Exception
{
  public SimulationException(FailureCategory category, bool retryable, int statusCode, string safeMessage, int? retryAfterSeconds = null)
      : base(safeMessage)
  {
    Category = category;
    Retryable = retryable;
    StatusCode = statusCode;
    SafeMessage = safeMessage;
    RetryAfterSeconds = retryAfterSeconds;
  }

  public FailureCategory Category { get; }
  public bool Retryable { get; }
  public int StatusCode { get; }
  public string SafeMessage { get; }
  public int? RetryAfterSeconds { get; }
}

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
    IReadOnlyList<TraceabilityFixture> Traceability);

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
}

public sealed class JsonSimulatorDataRepository : ISimulatorDataRepository
{
  private readonly SimulatorFixtureSet fixtures;

  public JsonSimulatorDataRepository(ILogger<JsonSimulatorDataRepository> logger)
  {
    var path = Path.Combine(AppContext.BaseDirectory, "simulator-fixtures.json");
    if (File.Exists(path))
    {
      var fixtureOptions = new JsonSerializerOptions(McrhJson.Options) { UnmappedMemberHandling = JsonUnmappedMemberHandling.Skip };
      var parsed = JsonSerializer.Deserialize<SimulatorFixtureSet>(File.ReadAllText(path), fixtureOptions);
      if (parsed is not null)
      {
        fixtures = parsed;
        logger.LogInformation("Loaded {ProductCount} synthetic products, {BatchCount} batches and {TraceCount} traceability fixtures.", parsed.Products.Count, parsed.Batches.Count, parsed.Traceability.Count);
        return;
      }
    }

    fixtures = BuiltInFixtures();
    logger.LogWarning("Synthetic fixture file was unavailable; using the minimal built-in local fixture set.");
  }

  public ProductSnapshot? GetProduct(string legalEntity, string itemNumber) =>
      fixtures.Products.FirstOrDefault(x => x.LegalEntity == legalEntity && x.ItemNumber == itemNumber);

  public BatchSnapshot? GetBatch(string legalEntity, string itemNumber, string batchNumber) =>
      fixtures.Batches.FirstOrDefault(x => x.LegalEntity == legalEntity && x.ItemNumber == itemNumber && x.BatchNumber == batchNumber);

  public TraceabilityFixture? GetTraceability(string legalEntity, string serialNumber) =>
      fixtures.Traceability.FirstOrDefault(x => x.LegalEntity == legalEntity && x.SerialNumber == serialNumber);

  private static SimulatorFixtureSet BuiltInFixtures()
  {
    var modified = new DateTimeOffset(2026, 7, 1, 8, 0, 0, TimeSpan.Zero);
    return new(
        [new("BE01", "PUMP-MX400", "MX400 Process Pump", "Industrial Pumps", "Active", modified)],
        [new("BE01", "PUMP-MX400", "BATCH-260421", "PROD-260421", new DateOnly(2026, 4, 21), "InvestigationRequired", "SO-260500", "SYNTH-CUST-001")],
        [new("BE01", "SERIAL-MX400-001", [new("serial", "Serial", "SERIAL-MX400-001"), new("batch", "Batch", "BATCH-260421"), new("item", "Item", "PUMP-MX400")], [new("serial", "batch", "belongs-to"), new("batch", "item", "produced-as")])]);
  }
}

public sealed class SimulationEngine
{
  private readonly McrhOptions options;

  public SimulationEngine(McrhOptions options) => this.options = options;

  public SimulationMode ParseAndValidate(string? raw)
  {
    if (string.IsNullOrWhiteSpace(raw)) return SimulationMode.Success;
    if (!options.AllowSimulationModes)
      throw new SimulationException(FailureCategory.PermanentContract, false, 400, "Simulation modes are disabled.");

    return raw switch
    {
      "success" => SimulationMode.Success,
      "not-found" => SimulationMode.NotFound,
      "throttled" => SimulationMode.Throttled,
      "delayed" => SimulationMode.Delayed,
      "transient-failure" => SimulationMode.TransientFailure,
      "permanent-failure" => SimulationMode.PermanentFailure,
      "duplicate" => SimulationMode.Duplicate,
      _ => throw new SimulationException(FailureCategory.Validation, false, 400, "The simulation mode is invalid."),
    };
  }

  public async Task ApplyBeforeResultAsync(SimulationMode mode, CancellationToken cancellationToken)
  {
    switch (mode)
    {
      case SimulationMode.NotFound:
        throw NotFound();
      case SimulationMode.Throttled:
        throw new SimulationException(FailureCategory.Throttling, true, 429, "The simulator is throttling this request.", 2);
      case SimulationMode.Delayed:
        await Task.Delay(options.SimulationDelayMilliseconds, cancellationToken);
        break;
      case SimulationMode.TransientFailure:
        throw new SimulationException(FailureCategory.TransientPlatform, true, 500, "A transient simulator failure occurred.");
      case SimulationMode.PermanentFailure:
        throw new SimulationException(FailureCategory.PermanentContract, false, 500, "The simulator rejected the request contract.");
    }
  }

  public static SimulationException NotFound() =>
      new(FailureCategory.NotFound, false, 404, "The requested synthetic record was not found.");

  public static string DeterministicReference(string prefix, string key)
  {
    var hash = SHA256.HashData(Encoding.UTF8.GetBytes(key));
    return $"{prefix}-{Convert.ToHexString(hash)[..12]}";
  }
}
