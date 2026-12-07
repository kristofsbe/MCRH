using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Services;

/// <summary>
/// Outbox dispatcher: claims due integration requests in Dataverse and returns them as queue
/// work items. A request whose worker died stays InProgress; once its claim is older than
/// <see cref="McrhOptions.StaleClaimSeconds"/> it is claimed again.
/// </summary>
public sealed class IntegrationDispatcher
{
  private readonly IDataverseClient dataverse;
  private readonly McrhOptions options;
  private readonly IClock clock;
  private readonly ILogger<IntegrationDispatcher> logger;

  public IntegrationDispatcher(IDataverseClient dataverse, McrhOptions options, IClock clock, ILogger<IntegrationDispatcher> logger)
  {
    this.dataverse = dataverse;
    this.options = options;
    this.clock = clock;
    this.logger = logger;
  }

  public async Task<IReadOnlyList<IntegrationWorkItem>> ClaimDueAsync(CancellationToken cancellationToken)
  {
    var now = clock.UtcNow;
    var claimed = await dataverse.ClaimDueIntegrationRequestsAsync(now, now.AddSeconds(-options.StaleClaimSeconds), options.DispatchBatchSize, options.MaxIntegrationAttempts, cancellationToken);
    if (claimed.Count > 0)
      logger.LogInformation("Dispatched {Count} integration request(s).", claimed.Count);
    return claimed;
  }
}
