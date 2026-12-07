using System.Security.Cryptography;
using System.Text;
using Azure;
using Azure.Data.Tables;

namespace Mcrh.Functions.Simulation;

public sealed class TableIdempotencyStore : IIdempotencyStore
{
  private const string TableName = "McrhSimulatorIdempotency";
  private readonly TableClient table;
  private readonly SemaphoreSlim initializationLock = new(1, 1);
  private volatile bool initialized;

  public TableIdempotencyStore(string storageConnectionString) =>
      table = new TableClient(storageConnectionString, TableName);

  public async Task<bool> TryAddAsync(string operation, string key, string externalReference, CancellationToken cancellationToken)
  {
    await EnsureTableAsync(cancellationToken);
    var entity = new TableEntity(Partition(operation), Row(key))
    {
      ["ExternalReference"] = externalReference,
      ["CreatedAtUtc"] = DateTimeOffset.UtcNow,
    };
    try
    {
      await table.AddEntityAsync(entity, cancellationToken);
      return true;
    }
    catch (RequestFailedException exception) when (exception.Status == 409)
    {
      return false;
    }
  }

  public async Task<string?> GetAsync(string operation, string key, CancellationToken cancellationToken)
  {
    await EnsureTableAsync(cancellationToken);
    var response = await table.GetEntityIfExistsAsync<TableEntity>(Partition(operation), Row(key), ["ExternalReference"], cancellationToken);
    return response.HasValue ? response.Value!.GetString("ExternalReference") : null;
  }

  private async Task EnsureTableAsync(CancellationToken cancellationToken)
  {
    if (initialized) return;
    await initializationLock.WaitAsync(cancellationToken);
    try
    {
      if (initialized) return;
      await table.CreateIfNotExistsAsync(cancellationToken);
      initialized = true;
    }
    finally
    {
      initializationLock.Release();
    }
  }

  private static string Partition(string operation) => Hash(operation);
  private static string Row(string key) => Hash(key);
  private static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
}
