using Mcrh.Functions.Infrastructure;
using System.Diagnostics;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Simulation;

namespace Mcrh.Functions.Tests;

public sealed class SimulationEngineTests
{
  [Theory]
  [InlineData(null, SimulationMode.Success)]
  [InlineData("", SimulationMode.Success)]
  [InlineData("success", SimulationMode.Success)]
  [InlineData("not-found", SimulationMode.NotFound)]
  [InlineData("throttled", SimulationMode.Throttled)]
  [InlineData("delayed", SimulationMode.Delayed)]
  [InlineData("transient-failure", SimulationMode.TransientFailure)]
  [InlineData("permanent-failure", SimulationMode.PermanentFailure)]
  [InlineData("duplicate", SimulationMode.Duplicate)]
  public void Parses_every_canonical_mode(string? raw, SimulationMode expected)
  {
    Assert.Equal(expected, EnabledEngine().ParseAndValidate(raw));
  }

  [Fact]
  public void Rejects_an_unknown_mode_as_non_retryable_validation_failure()
  {
    var exception = Assert.Throws<PlatformException>(() => EnabledEngine().ParseAndValidate("unknown"));

    Assert.Equal(FailureCategory.Validation, exception.Category);
    Assert.False(exception.Retryable);
    Assert.Equal(400, exception.StatusCode);
    Assert.Null(exception.RetryAfterSeconds);
  }

  [Fact]
  public void Rejects_explicit_modes_when_disabled_but_allows_implicit_success()
  {
    var engine = new SimulationEngine(new McrhOptions { AllowSimulationModes = false });

    Assert.Equal(SimulationMode.Success, engine.ParseAndValidate(null));
    var exception = Assert.Throws<PlatformException>(() => engine.ParseAndValidate("success"));
    Assert.Equal(FailureCategory.PermanentContract, exception.Category);
    Assert.False(exception.Retryable);
    Assert.Equal(400, exception.StatusCode);
  }

  [Theory]
  [InlineData(SimulationMode.Success)]
  [InlineData(SimulationMode.Duplicate)]
  public async Task Success_and_duplicate_do_not_fail_before_result(SimulationMode mode)
  {
    await EnabledEngine().ApplyBeforeResultAsync(mode, CancellationToken.None);
  }

  [Fact]
  public async Task Not_found_is_non_retryable_and_maps_to_404()
  {
    var exception = await Assert.ThrowsAsync<PlatformException>(
        () => EnabledEngine().ApplyBeforeResultAsync(SimulationMode.NotFound, CancellationToken.None));

    Assert.Equal(FailureCategory.NotFound, exception.Category);
    Assert.False(exception.Retryable);
    Assert.Equal(404, exception.StatusCode);
  }

  [Fact]
  public async Task Throttled_is_retryable_and_carries_retry_after()
  {
    var exception = await Assert.ThrowsAsync<PlatformException>(
        () => EnabledEngine().ApplyBeforeResultAsync(SimulationMode.Throttled, CancellationToken.None));

    Assert.Equal(FailureCategory.Throttling, exception.Category);
    Assert.True(exception.Retryable);
    Assert.Equal(429, exception.StatusCode);
    Assert.Equal(2, exception.RetryAfterSeconds);
  }

  [Fact]
  public async Task Transient_failure_is_retryable()
  {
    var exception = await Assert.ThrowsAsync<PlatformException>(
        () => EnabledEngine().ApplyBeforeResultAsync(SimulationMode.TransientFailure, CancellationToken.None));

    Assert.Equal(FailureCategory.TransientPlatform, exception.Category);
    Assert.True(exception.Retryable);
    Assert.Equal(500, exception.StatusCode);
  }

  [Fact]
  public async Task Permanent_failure_is_not_retryable()
  {
    var exception = await Assert.ThrowsAsync<PlatformException>(
        () => EnabledEngine().ApplyBeforeResultAsync(SimulationMode.PermanentFailure, CancellationToken.None));

    Assert.Equal(FailureCategory.PermanentContract, exception.Category);
    Assert.False(exception.Retryable);
    Assert.Equal(500, exception.StatusCode);
  }

  [Fact]
  public async Task Delayed_mode_observes_the_configured_delay()
  {
    var engine = new SimulationEngine(new McrhOptions
    {
      AllowSimulationModes = true,
      SimulationDelayMilliseconds = 35,
    });
    var stopwatch = Stopwatch.StartNew();

    await engine.ApplyBeforeResultAsync(SimulationMode.Delayed, CancellationToken.None);

    Assert.True(stopwatch.ElapsedMilliseconds >= 20, $"Observed only {stopwatch.ElapsedMilliseconds} ms.");
  }

  [Fact]
  public async Task Delayed_mode_honours_cancellation()
  {
    var engine = new SimulationEngine(new McrhOptions
    {
      AllowSimulationModes = true,
      SimulationDelayMilliseconds = 5_000,
    });
    using var cancellation = new CancellationTokenSource();
    cancellation.Cancel();

    await Assert.ThrowsAnyAsync<OperationCanceledException>(
        () => engine.ApplyBeforeResultAsync(SimulationMode.Delayed, cancellation.Token));
  }

  [Fact]
  public void Deterministic_reference_is_stable_compact_and_key_sensitive()
  {
    var first = SimulationEngine.DeterministicReference("QI", "demo-key");
    var repeated = SimulationEngine.DeterministicReference("QI", "demo-key");
    var different = SimulationEngine.DeterministicReference("QI", "other-key");

    Assert.Equal("QI-C48A01F49FD0", first);
    Assert.Equal(first, repeated);
    Assert.NotEqual(first, different);
    Assert.Matches("^QI-[A-F0-9]{12}$", first);
  }

  private static SimulationEngine EnabledEngine() => new(new McrhOptions { AllowSimulationModes = true });
}
