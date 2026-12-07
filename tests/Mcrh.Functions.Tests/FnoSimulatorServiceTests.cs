using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mcrh.Functions.Tests;

public sealed class FnoSimulatorServiceTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 13, 22, 0, 0, TimeSpan.Zero);

  [Fact]
  public async Task Product_query_returns_the_legal_entity_scoped_fixture()
  {
    var service = CreateService();

    var result = await service.GetProductAsync("BE01", "PUMP-MX400", "correlation-product", SimulationMode.Success, CancellationToken.None);

    Assert.Equal(200, result.StatusCode);
    var product = Assert.IsType<ProductSnapshot>(result.Body);
    Assert.Equal("BE01", product.LegalEntity);
    Assert.Equal("PUMP-MX400", product.ItemNumber);
    Assert.Equal("correlation-product", result.CorrelationId);
  }

  [Fact]
  public async Task Batch_and_traceability_queries_return_contract_dtos()
  {
    var service = CreateService();

    var batchResult = await service.GetBatchAsync("BE01", "PUMP-MX400", "BATCH-260421", "correlation-batch", SimulationMode.Success, CancellationToken.None);
    var traceResult = await service.GetTraceabilityAsync("BE01", "SERIAL-MX400-001", "correlation-trace", SimulationMode.Success, CancellationToken.None);

    Assert.IsType<BatchSnapshot>(batchResult.Body);
    var trace = Assert.IsType<TraceabilityResponse>(traceResult.Body);
    Assert.Equal(Now, trace.RetrievedAtUtc);
    Assert.Equal(2, trace.Nodes.Count);
    Assert.Single(trace.Edges);
  }

  [Theory]
  [InlineData(SimulationMode.NotFound, 404, "NOT_FOUND")]
  [InlineData(SimulationMode.Throttled, 429, "THROTTLED")]
  [InlineData(SimulationMode.TransientFailure, 500, "TRANSIENT_PLATFORM")]
  [InlineData(SimulationMode.PermanentFailure, 500, "PERMANENT_CONTRACT")]
  public async Task Query_modes_map_to_deterministic_problems(SimulationMode mode, int status, string code)
  {
    var result = await CreateService().GetProductAsync("BE01", "PUMP-MX400", "correlation-mode", mode, CancellationToken.None);

    Assert.Equal(status, result.StatusCode);
    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal(code, problem.Code);
    Assert.Equal("correlation-mode", problem.CorrelationId);
    Assert.Equal(mode == SimulationMode.Throttled ? 2 : null, problem.RetryAfterSeconds);
  }

  [Fact]
  public async Task Missing_fixture_maps_to_not_found_even_in_success_mode()
  {
    var result = await CreateService().GetProductAsync("NL01", "UNKNOWN", "correlation-missing", SimulationMode.Success, CancellationToken.None);

    Assert.Equal(404, result.StatusCode);
    Assert.Equal("NOT_FOUND", Assert.IsType<ProblemDetails>(result.Body).Code);
  }

  [Fact]
  public async Task Quality_command_is_created_once_then_returns_same_idempotent_result()
  {
    var service = CreateService();

    var first = await service.CreateQualityInvestigationAsync("BE01", TestData.ValidInvestigation(), "correlation-first", "same-key", SimulationMode.Success, CancellationToken.None);
    var second = await service.CreateQualityInvestigationAsync("BE01", TestData.ValidInvestigation(), "correlation-second", "same-key", SimulationMode.Success, CancellationToken.None);

    Assert.Equal(201, first.StatusCode);
    Assert.Equal(200, second.StatusCode);
    var accepted = Assert.IsType<CommandAccepted>(first.Body);
    var duplicate = Assert.IsType<CommandAccepted>(second.Body);
    Assert.Equal("Accepted", accepted.State);
    Assert.Equal("Duplicate", duplicate.State);
    Assert.Equal(accepted.ExternalReference, duplicate.ExternalReference);
    Assert.Equal("correlation-second", duplicate.CorrelationId);
  }

  [Fact]
  public async Task Command_idempotency_is_isolated_between_legal_entities()
  {
    var service = CreateService();

    var be = await service.CreateQualityInvestigationAsync("BE01", TestData.ValidInvestigation(), "correlation-be", "shared-company-key", SimulationMode.Success, CancellationToken.None);
    var nl = await service.CreateQualityInvestigationAsync("NL01", TestData.ValidInvestigation(), "correlation-nl", "shared-company-key", SimulationMode.Success, CancellationToken.None);
    var beReplay = await service.CreateQualityInvestigationAsync("BE01", TestData.ValidInvestigation(), "correlation-be-replay", "shared-company-key", SimulationMode.Success, CancellationToken.None);

    Assert.Equal(201, be.StatusCode);
    Assert.Equal(201, nl.StatusCode);
    Assert.Equal(200, beReplay.StatusCode);
    var beCommand = Assert.IsType<CommandAccepted>(be.Body);
    var nlCommand = Assert.IsType<CommandAccepted>(nl.Body);
    var beDuplicate = Assert.IsType<CommandAccepted>(beReplay.Body);
    Assert.NotEqual(beCommand.ExternalReference, nlCommand.ExternalReference);
    Assert.Equal(beCommand.ExternalReference, beDuplicate.ExternalReference);
    Assert.Equal("Duplicate", beDuplicate.State);
  }

  [Fact]
  public async Task Duplicate_mode_returns_deterministic_command_result_without_prior_state()
  {
    var result = await CreateService().CreateReplacementOrderAsync(
        "NL01",
        TestData.ValidReplacement(),
        "correlation-duplicate-mode",
        "new-key",
        SimulationMode.Duplicate,
        CancellationToken.None);

    Assert.Equal(200, result.StatusCode);
    var command = Assert.IsType<CommandAccepted>(result.Body);
    Assert.Equal("Duplicate", command.State);
    Assert.Matches("^RO-[A-F0-9]{12}$", command.ExternalReference);
  }

  [Fact]
  public async Task Invalid_command_returns_400_before_simulation_behavior()
  {
    var invalid = TestData.ValidReplacement() with { Quantity = 0 };

    var result = await CreateService().CreateReplacementOrderAsync(
        "BE01", invalid, "correlation-invalid", "key", SimulationMode.Throttled, CancellationToken.None);

    Assert.Equal(400, result.StatusCode);
    Assert.Equal("VALIDATION", Assert.IsType<ProblemDetails>(result.Body).Code);
  }

  [Theory]
  [InlineData(SimulationMode.NotFound, 400, "NOT_FOUND")]
  [InlineData(SimulationMode.Throttled, 429, "THROTTLED")]
  [InlineData(SimulationMode.TransientFailure, 500, "TRANSIENT_PLATFORM")]
  [InlineData(SimulationMode.PermanentFailure, 500, "PERMANENT_CONTRACT")]
  public async Task Command_modes_map_to_openapi_status_and_problem_code(SimulationMode mode, int status, string code)
  {
    var result = await CreateService().CreateQualityInvestigationAsync(
        "BE01",
        TestData.ValidInvestigation(),
        "correlation-command-mode",
        "command-mode-key",
        mode,
        CancellationToken.None);

    Assert.Equal(status, result.StatusCode);
    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal(code, problem.Code);
    Assert.Equal("correlation-command-mode", problem.CorrelationId);
  }

  [Fact]
  public async Task Event_is_accepted_once_and_then_conflicts()
  {
    var service = CreateService();

    var first = await service.SimulateEventAsync(TestData.ValidEvent(), "correlation-event-1", "event-key", SimulationMode.Success, CancellationToken.None);
    var second = await service.SimulateEventAsync(TestData.ValidEvent(), "correlation-event-2", "event-key", SimulationMode.Success, CancellationToken.None);

    Assert.Equal(202, first.StatusCode);
    Assert.IsType<EventAccepted>(first.Body);
    Assert.Equal(409, second.StatusCode);
    Assert.Equal("DUPLICATE", Assert.IsType<ProblemDetails>(second.Body).Code);
  }

  [Fact]
  public async Task Explicit_duplicate_event_mode_always_conflicts()
  {
    var result = await CreateService().SimulateEventAsync(
        TestData.ValidEvent(), "correlation-event-duplicate", "unused-key", SimulationMode.Duplicate, CancellationToken.None);

    Assert.Equal(409, result.StatusCode);
    Assert.Equal("DUPLICATE", Assert.IsType<ProblemDetails>(result.Body).Code);
  }

  [Theory]
  [InlineData(SimulationMode.NotFound, 400, "NOT_FOUND")]
  [InlineData(SimulationMode.Throttled, 429, "THROTTLED")]
  [InlineData(SimulationMode.TransientFailure, 500, "TRANSIENT_PLATFORM")]
  [InlineData(SimulationMode.PermanentFailure, 500, "PERMANENT_CONTRACT")]
  public async Task Event_modes_map_to_openapi_status_and_problem_code(SimulationMode mode, int status, string code)
  {
    var result = await CreateService().SimulateEventAsync(
        TestData.ValidEvent(),
        "correlation-event-mode",
        "event-mode-key",
        mode,
        CancellationToken.None);

    Assert.Equal(status, result.StatusCode);
    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal(code, problem.Code);
    Assert.Equal("correlation-event-mode", problem.CorrelationId);
  }

  [Fact]
  public async Task A_throttled_once_product_returns_429_on_the_first_call_per_correlation_only()
  {
    var service = CreateService(new StubSimulatorDataRepository { ThrottledOnce = true });

    var first = await service.GetProductAsync("BE01", "PUMP-MX400", "correlation-a", SimulationMode.Success, CancellationToken.None);
    var retry = await service.GetProductAsync("BE01", "PUMP-MX400", "correlation-a", SimulationMode.Success, CancellationToken.None);
    var otherCorrelation = await service.GetProductAsync("BE01", "PUMP-MX400", "correlation-b", SimulationMode.Success, CancellationToken.None);

    Assert.Equal(429, first.StatusCode);
    Assert.Equal(2, first.RetryAfterSeconds);
    Assert.Equal(200, retry.StatusCode);
    Assert.Equal(429, otherCorrelation.StatusCode);
  }

  private static FnoSimulatorService CreateService(StubSimulatorDataRepository? data = null) => new(
      data ?? new StubSimulatorDataRepository(),
      new InMemoryIdempotencyStore(),
      new SimulationEngine(new McrhOptions { AllowSimulationModes = true, SimulationDelayMilliseconds = 1 }),
      new FakeClock(Now),
      new McrhTelemetry(),
      NullLogger<FnoSimulatorService>.Instance);
}
