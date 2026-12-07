using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Azure.Core;
using Azure.Identity;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Simulation;

namespace Mcrh.Functions.Dataverse;

public sealed class DataverseWebApiClient : IDataverseClient
{
  private const int PublicWebSource = 100000002;
  private const int IntegrationPending = 100000001;
  private const int IntegrationInProgress = 100000002;
  private const int IntegrationComplete = 100000003;
  private const int IntegrationFailed = 100000004;
  private const int ProductActive = 100000000;
  private const int ProductDiscontinued = 100000001;
  private const int ProductBlocked = 100000002;
  private const int BatchAvailable = 100000000;
  private const int BatchOnHold = 100000001;
  private const int BatchInvestigationRequired = 100000002;
  private const int BatchReleased = 100000003;

  private readonly HttpClient httpClient;
  private readonly McrhOptions options;
  private readonly TokenCredential credential;

  public DataverseWebApiClient(HttpClient httpClient, McrhOptions options)
      : this(httpClient, options, CreateCredential(options)) { }

  public DataverseWebApiClient(HttpClient httpClient, McrhOptions options, TokenCredential credential)
  {
    this.httpClient = httpClient;
    this.options = options;
    this.credential = credential;
  }

  public async Task<ComplaintCreateResult> CreateComplaintAsync(ComplaintCreateModel complaint, CancellationToken cancellationToken)
  {
    var alternateKey = $"mcrh_source={PublicWebSource},mcrh_idempotencykey='{EscapeOData(complaint.IdempotencyKey)}'";
    var request = await CreateRequestAsync(HttpMethod.Patch, $"mcrh_qualitycomplaints({alternateKey})", cancellationToken);
    request.Headers.TryAddWithoutValidation("If-None-Match", "*");
    request.Content = JsonContent.Create(new Dictionary<string, object?>
    {
      ["mcrh_name"] = complaint.ComplaintReference,
      ["mcrh_source"] = PublicWebSource,
      ["mcrh_reportername"] = complaint.ReporterName,
      ["mcrh_reporteremail"] = complaint.ReporterEmail,
      ["mcrh_company"] = complaint.Company,
      ["mcrh_legalentity"] = complaint.LegalEntity,
      ["mcrh_itemnumber"] = complaint.ItemNumber,
      ["mcrh_serialnumber"] = complaint.SerialNumber,
      ["mcrh_batchnumber"] = complaint.BatchNumber,
      ["mcrh_description"] = complaint.Description,
      ["mcrh_perceivedseverity"] = 100000000 + (int)complaint.PerceivedSeverity,
      ["mcrh_customerimpact"] = complaint.CustomerImpact,
      ["mcrh_consentaccepted"] = complaint.ConsentAccepted,
      ["mcrh_sourcepage"] = complaint.SourcePage,
      ["mcrh_correlationid"] = complaint.CorrelationId,
      ["mcrh_idempotencykey"] = complaint.IdempotencyKey,
    }, options: McrhJson.Options);

    using var response = await httpClient.SendAsync(request, cancellationToken);
    if (response.StatusCode is HttpStatusCode.PreconditionFailed or HttpStatusCode.Conflict)
      return new ComplaintCreateResult(complaint.ComplaintReference, true);

    await EnsureSuccessAsync(response, "Dataverse rejected complaint creation.", cancellationToken);
    return new ComplaintCreateResult(complaint.ComplaintReference, false);
  }

  public async Task UpsertProductSnapshotAsync(ProductSnapshot product, DateTimeOffset retrievedAtUtc, CancellationToken cancellationToken)
  {
    var key = $"mcrh_legalentity='{EscapeOData(product.LegalEntity)}',mcrh_itemnumber='{EscapeOData(product.ItemNumber)}'";
    await PatchAsync($"mcrh_productsnapshots({key})", new Dictionary<string, object?>
    {
      ["mcrh_name"] = $"{product.LegalEntity}-{product.ItemNumber}",
      ["mcrh_legalentity"] = product.LegalEntity,
      ["mcrh_itemnumber"] = product.ItemNumber,
      ["mcrh_productname"] = product.ProductName,
      ["mcrh_productfamily"] = product.ProductFamily,
      ["mcrh_lifecyclestate"] = product.LifecycleState switch { "Discontinued" => ProductDiscontinued, "Blocked" => ProductBlocked, _ => ProductActive },
      ["mcrh_fnomodifiedatutc"] = product.ModifiedAtUtc,
      ["mcrh_snapshotretrievedatutc"] = retrievedAtUtc,
      ["mcrh_payloadhash"] = Hash(JsonSerializer.Serialize(product, McrhJson.Options)),
    }, cancellationToken);
  }

  public async Task UpsertBatchSnapshotAsync(BatchSnapshot batch, DateTimeOffset retrievedAtUtc, CancellationToken cancellationToken)
  {
    var key = $"mcrh_legalentity='{EscapeOData(batch.LegalEntity)}',mcrh_itemnumber='{EscapeOData(batch.ItemNumber)}',mcrh_batchnumber='{EscapeOData(batch.BatchNumber)}'";
    await PatchAsync($"mcrh_batchsnapshots({key})", new Dictionary<string, object?>
    {
      ["mcrh_name"] = $"{batch.LegalEntity}-{batch.ItemNumber}-{batch.BatchNumber}",
      ["mcrh_legalentity"] = batch.LegalEntity,
      ["mcrh_itemnumber"] = batch.ItemNumber,
      ["mcrh_batchnumber"] = batch.BatchNumber,
      ["mcrh_productionordernumber"] = batch.ProductionOrderNumber,
      ["mcrh_manufacturingdate"] = batch.ManufacturingDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
      ["mcrh_qualitystatus"] = batch.QualityStatus switch { "OnHold" => BatchOnHold, "InvestigationRequired" => BatchInvestigationRequired, "Released" => BatchReleased, _ => BatchAvailable },
      ["mcrh_salesordernumber"] = batch.SalesOrderNumber,
      ["mcrh_customeraccountnumber"] = batch.CustomerAccountNumber,
      ["mcrh_snapshotretrievedatutc"] = retrievedAtUtc,
    }, cancellationToken);
  }

  public Task MarkIntegrationAttemptStartedAsync(string requestIdempotencyKey, int attempt, DateTimeOffset startedAtUtc, CancellationToken cancellationToken) =>
      ApplyLifecycleAsync(requestIdempotencyKey, IntegrationInProgress, new Dictionary<string, object?>
      {
        ["mcrh_state"] = IntegrationInProgress,
        ["mcrh_attemptcount"] = attempt,
        ["mcrh_lastattemptatutc"] = startedAtUtc,
        ["mcrh_nextattemptatutc"] = null,
        ["mcrh_completedatutc"] = null,
        ["mcrh_lasterror"] = null,
      }, cancellationToken);

  public Task MarkIntegrationCompleteAsync(string requestIdempotencyKey, int attempt, DateTimeOffset completedAtUtc, CancellationToken cancellationToken) =>
      ApplyLifecycleAsync(requestIdempotencyKey, IntegrationComplete, new Dictionary<string, object?>
      {
        ["mcrh_state"] = IntegrationComplete,
        ["mcrh_attemptcount"] = attempt,
        ["mcrh_lastattemptatutc"] = completedAtUtc,
        ["mcrh_nextattemptatutc"] = null,
        ["mcrh_completedatutc"] = completedAtUtc,
        ["mcrh_lasterror"] = null,
      }, cancellationToken);

  public Task RecordIntegrationFailureAsync(IntegrationFailure failure, CancellationToken cancellationToken)
  {
    var terminalState = failure.Retryable ? IntegrationPending : IntegrationFailed;
    var failureBody = new Dictionary<string, object?>
    {
      ["mcrh_name"] = $"Failure-{failure.RequestReference}-{failure.Attempt}-{failure.OccurredAtUtc:yyyyMMddHHmmss}",
      ["mcrh_integrationrequestid@odata.bind"] = $"/mcrh_integrationrequests(mcrh_idempotencykey='{EscapeOData(failure.RequestIdempotencyKey)}')",
      ["mcrh_category"] = 100000000 + (int)failure.Category,
      ["mcrh_retryable"] = failure.Retryable,
      ["mcrh_httpstatus"] = failure.HttpStatus,
      ["mcrh_message"] = failure.SafeMessage,
      ["mcrh_firstoccurredatutc"] = failure.OccurredAtUtc,
      ["mcrh_lastoccurredatutc"] = failure.OccurredAtUtc,
      ["mcrh_resolved"] = false,
    };
    var requestBody = new Dictionary<string, object?>
    {
      ["mcrh_state"] = terminalState,
      ["mcrh_attemptcount"] = failure.Attempt,
      ["mcrh_lastattemptatutc"] = failure.OccurredAtUtc,
      ["mcrh_nextattemptatutc"] = failure.NextAttemptAtUtc,
      ["mcrh_completedatutc"] = failure.Retryable ? null : failure.OccurredAtUtc,
      ["mcrh_lasterror"] = failure.SafeMessage,
    };
    return ApplyLifecycleAsync(
        failure.RequestIdempotencyKey,
        terminalState,
        requestBody,
        cancellationToken,
        new BatchOperation(HttpMethod.Post, "mcrh_integrationfailures", failureBody));
  }

  public async Task<IReadOnlyList<ReconciliationCandidate>> GetReconciliationCandidatesAsync(DateTimeOffset staleBeforeUtc, DateTimeOffset eligibleAtUtc, CancellationToken cancellationToken)
  {
    var filter = Uri.EscapeDataString($"((mcrh_state eq {IntegrationPending} and (mcrh_nextattemptatutc eq null or mcrh_nextattemptatutc le {eligibleAtUtc:O}) and (mcrh_lastattemptatutc eq null or mcrh_lastattemptatutc lt {staleBeforeUtc:O})) or (mcrh_state eq {IntegrationInProgress} and mcrh_lastattemptatutc lt {staleBeforeUtc:O}))");
    var request = await CreateRequestAsync(HttpMethod.Get, $"mcrh_integrationrequests?$select=mcrh_name,mcrh_operation,mcrh_correlationid,mcrh_idempotencykey,mcrh_legalentity,mcrh_attemptcount,mcrh_lastattemptatutc&$expand=mcrh_qualitycomplaintid($select=mcrh_itemnumber,mcrh_batchnumber,mcrh_serialnumber)&$filter={filter}&$top=50", cancellationToken);
    using var response = await httpClient.SendAsync(request, cancellationToken);
    await EnsureSuccessAsync(response, "Dataverse reconciliation query failed.", cancellationToken);
    using var document = JsonDocument.Parse(await response.Content.ReadAsStreamAsync(cancellationToken));
    var results = new List<ReconciliationCandidate>();
    foreach (var row in document.RootElement.GetProperty("value").EnumerateArray())
    {
      var operationNumber = row.GetProperty("mcrh_operation").GetInt32() - 100000000;
      if (!Enum.IsDefined(typeof(IntegrationOperation), operationNumber)) continue;
      var item = new IntegrationWorkItem(
          row.GetProperty("mcrh_name").GetString()!,
          (IntegrationOperation)operationNumber,
          row.GetProperty("mcrh_correlationid").GetString()!,
          row.GetProperty("mcrh_idempotencykey").GetString()!,
          row.GetProperty("mcrh_legalentity").GetString()!,
          ReadExpanded(row, "mcrh_itemnumber") ?? string.Empty,
          ReadExpanded(row, "mcrh_batchnumber"),
          ReadExpanded(row, "mcrh_serialnumber"),
          checked(row.GetProperty("mcrh_attemptcount").GetInt32() + 1));
      var last = row.TryGetProperty("mcrh_lastattemptatutc", out var lastValue) && lastValue.ValueKind == JsonValueKind.String
          ? lastValue.GetDateTimeOffset()
          : DateTimeOffset.MinValue;
      results.Add(new ReconciliationCandidate(item, last));
    }
    return results;
  }

  private Task ApplyLifecycleAsync(
      string requestIdempotencyKey,
      int complaintState,
      Dictionary<string, object?> requestBody,
      CancellationToken cancellationToken,
      params BatchOperation[] precedingOperations)
  {
    var requestPath = $"mcrh_integrationrequests(mcrh_idempotencykey='{EscapeOData(requestIdempotencyKey)}')";
    var operations = new List<BatchOperation>(precedingOperations)
    {
      new(HttpMethod.Patch, $"{requestPath}/mcrh_qualitycomplaintid", new Dictionary<string, object?>
      {
        ["mcrh_integrationstate"] = complaintState,
      }),
      new(HttpMethod.Patch, requestPath, requestBody),
    };
    return SendAtomicBatchAsync(operations, cancellationToken);
  }

  private async Task SendAtomicBatchAsync(IReadOnlyList<BatchOperation> operations, CancellationToken cancellationToken)
  {
    var batchBoundary = $"batch_{Guid.NewGuid():N}";
    var changesetBoundary = $"changeset_{Guid.NewGuid():N}";
    var body = new StringBuilder();
    body.Append("--").Append(batchBoundary).Append("\r\n")
        .Append("Content-Type: multipart/mixed; boundary=").Append(changesetBoundary).Append("\r\n\r\n");
    for (var index = 0; index < operations.Count; index++)
    {
      var operation = operations[index];
      body.Append("--").Append(changesetBoundary).Append("\r\n")
          .Append("Content-Type: application/http\r\n")
          .Append("Content-Transfer-Encoding: binary\r\n")
          .Append("Content-ID: ").Append(index + 1).Append("\r\n\r\n")
          .Append(operation.Method.Method).Append(" /api/data/v9.2/").Append(operation.RelativePath).Append(" HTTP/1.1\r\n")
          .Append("Content-Type: application/json; charset=utf-8\r\n")
          .Append("Accept: application/json\r\n\r\n")
          .Append(JsonSerializer.Serialize(operation.Body, McrhJson.Options)).Append("\r\n");
    }
    body.Append("--").Append(changesetBoundary).Append("--\r\n")
        .Append("--").Append(batchBoundary).Append("--\r\n");

    using var request = await CreateRequestAsync(HttpMethod.Post, "$batch", cancellationToken);
    request.Content = new StringContent(body.ToString(), Encoding.UTF8);
    request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse($"multipart/mixed; boundary={batchBoundary}");
    using var response = await httpClient.SendAsync(request, cancellationToken);
    await EnsureSuccessAsync(response, "Dataverse rejected an integration lifecycle transaction.", cancellationToken);
    var responseBody = await response.Content.ReadAsStringAsync(cancellationToken);
    EnsureBatchOperationsSucceeded(responseBody, operations.Count);
  }

  private static void EnsureBatchOperationsSucceeded(string responseBody, int expectedCount)
  {
    const string marker = "HTTP/1.1 ";
    var offset = 0;
    var count = 0;
    while ((offset = responseBody.IndexOf(marker, offset, StringComparison.OrdinalIgnoreCase)) >= 0)
    {
      count++;
      var statusOffset = offset + marker.Length;
      if (statusOffset + 3 <= responseBody.Length && int.TryParse(responseBody.AsSpan(statusOffset, 3), out var status) && status >= 400)
      {
        var (category, retryable) = ClassifyStatus(status);
        throw new SimulationException(category, retryable, status, "Dataverse rejected an integration lifecycle transaction.");
      }
      offset = statusOffset + 3;
    }
    if (count != expectedCount)
      throw new SimulationException(FailureCategory.TransientPlatform, true, 500, "Dataverse returned an incomplete integration lifecycle transaction response.");
  }

  private static TokenCredential CreateCredential(McrhOptions options)
  {
    if (options.ResolveDataverseMode() is DataverseConfigurationMode.ManagedIdentity)
      return new ManagedIdentityCredential(options.ClientId);
    return new ClientSecretCredential(options.TenantId!, options.ClientId!, options.ClientSecret!);
  }

  private async Task<HttpRequestMessage> CreateRequestAsync(HttpMethod method, string relativePath, CancellationToken cancellationToken)
  {
    var baseUri = new Uri(options.DataverseUrl!.TrimEnd('/') + "/");
    AccessToken token;
    try
    {
      token = await credential.GetTokenAsync(new TokenRequestContext([$"{baseUri.GetLeftPart(UriPartial.Authority)}/.default"]), cancellationToken);
    }
    catch (CredentialUnavailableException)
    {
      throw new SimulationException(FailureCategory.Authentication, false, 500, "Dataverse authentication is unavailable.");
    }
    catch (AuthenticationFailedException)
    {
      throw new SimulationException(FailureCategory.Authentication, false, 500, "Dataverse authentication failed.");
    }
    catch (Azure.RequestFailedException)
    {
      throw new SimulationException(FailureCategory.TransientPlatform, true, 500, "The identity platform could not issue a Dataverse token.");
    }
    var request = new HttpRequestMessage(method, new Uri(baseUri, $"api/data/v9.2/{relativePath}"));
    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Token);
    request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
    request.Headers.TryAddWithoutValidation("OData-Version", "4.0");
    request.Headers.TryAddWithoutValidation("OData-MaxVersion", "4.0");
    return request;
  }

  private async Task PatchAsync(string relativePath, Dictionary<string, object?> body, CancellationToken cancellationToken)
  {
    using var request = await CreateRequestAsync(HttpMethod.Patch, relativePath, cancellationToken);
    request.Content = JsonContent.Create(body, options: McrhJson.Options);
    using var response = await httpClient.SendAsync(request, cancellationToken);
    await EnsureSuccessAsync(response, "Dataverse upsert failed.", cancellationToken);
  }

  private static async Task EnsureSuccessAsync(HttpResponseMessage response, string safeMessage, CancellationToken cancellationToken)
  {
    if (response.IsSuccessStatusCode) return;
    _ = await response.Content.ReadAsStringAsync(cancellationToken);
    var status = (int)response.StatusCode;
    var (category, retryable) = ClassifyStatus(status);
    throw new SimulationException(category, retryable, status, safeMessage, response.Headers.RetryAfter?.Delta is { } delay ? (int)delay.TotalSeconds : null);
  }

  private static string EscapeOData(string value) => value.Replace("'", "''", StringComparison.Ordinal);
  private static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
  private static string? ReadExpanded(JsonElement row, string propertyName) =>
      row.TryGetProperty("mcrh_qualitycomplaintid", out var complaint) && complaint.ValueKind == JsonValueKind.Object && complaint.TryGetProperty(propertyName, out var value)
          ? value.GetString()
          : null;

  private static (FailureCategory Category, bool Retryable) ClassifyStatus(int status) => status switch
  {
    401 => (FailureCategory.Authentication, false),
    403 => (FailureCategory.Authorization, false),
    404 => (FailureCategory.NotFound, false),
    429 => (FailureCategory.Throttling, true),
    >= 500 => (FailureCategory.TransientPlatform, true),
    _ => (FailureCategory.PermanentContract, false),
  };

  private sealed record BatchOperation(HttpMethod Method, string RelativePath, Dictionary<string, object?> Body);
}
