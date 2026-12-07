using System.Text.Json;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Simulation;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mcrh.Functions.Tests;

public sealed class SimulatorFixtureRepositoryTests
{
  [Fact]
  public void Packaged_repository_loads_all_synthetic_fixture_counts_and_scoped_keys()
  {
    var path = Path.Combine(AppContext.BaseDirectory, "simulator-fixtures.json");
    Assert.True(File.Exists(path), $"Expected packaged simulator fixture at {path}.");
    var fixtures = JsonSerializer.Deserialize<SimulatorFixtureSet>(File.ReadAllText(path), McrhJson.Options);
    Assert.NotNull(fixtures);
    Assert.Equal(15, fixtures!.Products.Count);
    Assert.Equal(20, fixtures.Batches.Count);
    Assert.Equal(3, fixtures.Traceability.Count);

    var repository = new JsonSimulatorDataRepository(NullLogger<JsonSimulatorDataRepository>.Instance);

    Assert.Equal("MX400 Process Pump", repository.GetProduct("BE01", "PUMP-MX400")?.ProductName);
    Assert.NotNull(repository.GetProduct("NL01", "PUMP-MX400"));
    Assert.Null(repository.GetProduct("DE01", "PUMP-MX400"));
    Assert.Equal("InvestigationRequired", repository.GetBatch("BE01", "PUMP-MX400", "BATCH-260421")?.QualityStatus);
    Assert.NotNull(repository.GetTraceability("NL01", "SN-M300-NL-002"));
    Assert.Null(repository.GetTraceability("BE01", "SN-M300-NL-002"));
  }
}
