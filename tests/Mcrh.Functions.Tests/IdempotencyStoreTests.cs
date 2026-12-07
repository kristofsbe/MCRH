using Mcrh.Functions.Simulation;

namespace Mcrh.Functions.Tests;

public sealed class IdempotencyStoreTests
{
  [Fact]
  public async Task Same_operation_and_key_are_stored_once()
  {
    var store = new InMemoryIdempotencyStore();

    Assert.True(await store.TryAddAsync("quality-investigation", "demo-key", "QI-001", CancellationToken.None));
    Assert.False(await store.TryAddAsync("quality-investigation", "demo-key", "QI-002", CancellationToken.None));
    var existing = await store.GetAsync("quality-investigation", "demo-key", CancellationToken.None);
    Assert.Equal("QI-001", existing);
  }

  [Fact]
  public async Task Same_key_is_scoped_by_operation()
  {
    var store = new InMemoryIdempotencyStore();

    Assert.True(await store.TryAddAsync("quality-investigation", "demo-key", "QI-001", CancellationToken.None));
    Assert.True(await store.TryAddAsync("replacement-order", "demo-key", "RO-001", CancellationToken.None));
    var investigation = await store.GetAsync("quality-investigation", "demo-key", CancellationToken.None);
    var replacement = await store.GetAsync("replacement-order", "demo-key", CancellationToken.None);
    Assert.Equal("QI-001", investigation);
    Assert.Equal("RO-001", replacement);
  }

  [Fact]
  public async Task Concurrent_adds_have_exactly_one_winner()
  {
    var store = new InMemoryIdempotencyStore();
    var attempts = Enumerable.Range(0, 64)
        .Select(index => Task.Run(() => store.TryAddAsync("event", "same-key", $"EVT-{index}", CancellationToken.None)));

    var results = await Task.WhenAll(attempts);

    Assert.Single(results, result => result);
    var existing = await store.GetAsync("event", "same-key", CancellationToken.None);
    Assert.StartsWith("EVT-", existing, StringComparison.Ordinal);
  }
}
