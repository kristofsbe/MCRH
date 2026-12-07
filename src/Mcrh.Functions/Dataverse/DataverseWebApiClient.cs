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

  public async Task<IReadOnlyList<IntegrationWorkItem>> ClaimDueIntegrationRequestsAsync(DateTimeOffset nowUtc, DateTimeOffset staleClaimBeforeUtc, int maxCount, CancellationToken cancellationToken)
  {
    var filter = Uri.EscapeDataString(
        $"(mcrh_state eq {IntegrationPending} and (mcrh_nextattemptatutc eq null or mcrh_nextattemptatutc le {nowUtc.UtcDateTime:O})) " +
        $"or (mcrh_state eq {IntegrationInProgress} and mcrh_lastattemptatutc lt {staleClaimBeforeUtc.UtcDateTime:O})");
    var request = await CreateRequestAsync(HttpMethod.Get,
        "mcrh_integrationrequests?$select=mcrh_name,mcrh_operation,mcrh_correlationid,mcrh_idempotencykey,mcrh_legalentity,mcrh_attemptcount" +
        "&$expand=mcrh_qualitycomplaintid($select=mcrh_itemnumber,mcrh_batchnumber,mcrh_serialnumber)" +
        $"&$filter={filter}&$orderby=mcrh_nextattemptatutc asc&$top={maxCount}", cancellationToken);
    using var response = await httpClient.SendAsync(request, cancellationToken);
    await EnsureSuccessAsync(response, "Dataverse outbox query failed.", cancellationToken);
    using var document = JsonDocument.Parse(await response.Content.ReadAsStreamAsync(cancellationToken));

    var claimed = new List<IntegrationWorkItem>();
    foreach (var row in document.RootElement.GetProperty("value").EnumerateArray())
    {
      var operationNumber = row.GetProperty("mcrh_operation").GetInt32() - 100000000;
      var item = new IntegrationWorkItem(
          row.GetProperty("mcrh_name").GetString()!,
          Enum.IsDefined(typeof(IntegrationOperation), operationNumber) ? (IntegrationOperation)operationNumber : IntegrationOperation.Reconcile,
          row.GetProperty("mcrh_correlationid").GetString()!,
          row.GetProperty("mcrh_idempotencykey").GetString()!,
          row.GetProperty("mcrh_legalentity").GetString()!,
          ReadExpanded(row, "mcrh_itemnumber") ?? string.Empty,
          ReadExpanded(row, "mcrh_batchnumber"),
          ReadExpanded(row, "mcrh_serialnumber"),
          checked(row.GetProperty("mcrh_attemptcount").GetInt32() + 1));
      var etag = row.GetProperty("@odata.etag").GetString()!;

      // Optimistic concurrency: if another dispatcher claimed the row since the query, the
      // If-Match fails with 412 and the row is skipped.
      try
      {
        await ApplyLifecycleAsync(item.IdempotencyKey, IntegrationInProgress, new Dictionary<string, object?>
        {
          ["mcrh_state"] = IntegrationInProgress,
          ["mcrh_attemptcount"] = item.Attempt,
          ["mcrh_lastattemptatutc"] = nowUtc,
          ["mcrh_nextattemptatutc"] = null,
          ["mcrh_lasterror"] = null,
        }, cancellationToken, ifMatch: etag);
        claimed.Add(item);
      }
      catch (PlatformException exception) when (exception.StatusCode == (int)HttpStatusCode.PreconditionFailed)
      {
      }
    }
    return claimed;
  }

  public async Task CompleteEnrichmentAsync(IntegrationWorkItem item, ProductSnapshot product, BatchSnapshot? batch, DateTimeOffset completedAtUtc, CancellationToken cancellationToken)
  {
    var productKey = $"mcrh_legalentity='{EscapeOData(product.LegalEntity)}',mcrh_itemnumber='{EscapeOData(product.ItemNumber)}'";
    await PatchAsync($"mcrh_productsnapshots({productKey})", new Dictionary<string, object?>
    {
      ["mcrh_name"] = $"{product.LegalEntity}-{product.ItemNumber}",
      ["mcrh_legalentity"] = product.LegalEntity,
      ["mcrh_itemnumber"] = product.ItemNumber,
      ["mcrh_productname"] = product.ProductName,
      ["mcrh_productfamily"] = product.ProductFamily,
      ["mcrh_lifecyclestate"] = product.LifecycleState switch { "Discontinued" => ProductDiscontinued, "Blocked" => ProductBlocked, _ => ProductActive },
      ["mcrh_fnomodifiedatutc"] = product.ModifiedAtUtc,
      ["mcrh_snapshotretrievedatutc"] = completedAtUtc,
      ["mcrh_payloadhash"] = Hash(JsonSerializer.Serialize(product, McrhJson.Options)),
    }, cancellationToken);

    var complaintLinks = new Dictionary<string, object?>
    {
      ["mcrh_integrationstate"] = IntegrationComplete,
      ["mcrh_productsnapshotid@odata.bind"] = $"/mcrh_productsnapshots({productKey})",
    };

    if (batch is not null)
    {
      var batchKey = $"mcrh_legalentity='{EscapeOData(batch.LegalEntity)}',mcrh_itemnumber='{EscapeOData(batch.ItemNumber)}',mcrh_batchnumber='{EscapeOData(batch.BatchNumber)}'";
      await PatchAsync($"mcrh_batchsnapshots({batchKey})", new Dictionary<string, object?>
      {
        ["mcrh_name"] = $"{batch.LegalEntity}-{batch.ItemNumber}-{batch.BatchNumber}",
        ["mcrh_legalentity"] = batch.LegalEntity,
        ["mcrh_itemnumber"] = batch.ItemNumber,
        ["mcrh_batchnumber"] = batch.BatchNumber,
        ["mcrh_productionordernumber"] = batch.ProductionOrderNumber,
        ["mcrh_manufacturingdate"] = batch.ManufacturingDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["mcrh_qualitystatus"] = BatchStatusValue(batch.QualityStatus),
        ["mcrh_salesordernumber"] = batch.SalesOrderNumber,
        ["mcrh_customeraccountnumber"] = batch.CustomerAccountNumber,
        ["mcrh_snapshotretrievedatutc"] = completedAtUtc,
      }, cancellationToken);
      complaintLinks["mcrh_batchsnapshotid@odata.bind"] = $"/mcrh_batchsnapshots({batchKey})";
    }

    await ApplyLifecycleAsync(item.IdempotencyKey, complaintLinks, new Dictionary<string, object?>
    {
      ["mcrh_state"] = IntegrationComplete,
      ["mcrh_attemptcount"] = item.Attempt,
      ["mcrh_nextattemptatutc"] = null,
      ["mcrh_completedatutc"] = completedAtUtc,
      ["mcrh_lasterror"] = null,
    }, cancellationToken);
  }

  public async Task<ComplaintIntegrationStatus?> GetComplaintStatusAsync(string complaintReference, CancellationToken cancellationToken)
  {
    var filter = Uri.EscapeDataString($"mcrh_name eq '{EscapeOData(complaintReference)}'");
    var request = await CreateRequestAsync(HttpMethod.Get,
        "mcrh_qualitycomplaints?$select=mcrh_name,mcrh_legalentity,mcrh_itemnumber,mcrh_batchnumber,mcrh_integrationstate" +
        "&$expand=mcrh_productsnapshotid($select=mcrh_legalentity,mcrh_itemnumber,mcrh_productname,mcrh_productfamily,mcrh_lifecyclestate,mcrh_fnomodifiedatutc,mcrh_snapshotretrievedatutc)," +
        "mcrh_batchsnapshotid($select=mcrh_legalentity,mcrh_itemnumber,mcrh_batchnumber,mcrh_productionordernumber,mcrh_manufacturingdate,mcrh_qualitystatus,mcrh_salesordernumber,mcrh_customeraccountnumber)," +
        "mcrh_qualitycomplaint_requests($select=mcrh_attemptcount,mcrh_lasterror,mcrh_nextattemptatutc;$orderby=createdon desc;$top=1)" +
        $"&$filter={filter}&$top=1", cancellationToken);
    using var response = await httpClient.SendAsync(request, cancellationToken);
    await EnsureSuccessAsync(response, "Dataverse complaint query failed.", cancellationToken);
    using var document = JsonDocument.Parse(await response.Content.ReadAsStreamAsync(cancellationToken));
    var rows = document.RootElement.GetProperty("value");
    if (rows.GetArrayLength() == 0) return null;
    var row = rows[0];

    ProductSnapshot? product = null;
    DateTimeOffset? retrievedAt = null;
    if (row.TryGetProperty("mcrh_productsnapshotid", out var p) && p.ValueKind == JsonValueKind.Object)
    {
      product = new ProductSnapshot(
          p.GetProperty("mcrh_legalentity").GetString()!, p.GetProperty("mcrh_itemnumber").GetString()!,
          p.GetProperty("mcrh_productname").GetString()!, p.GetProperty("mcrh_productfamily").GetString()!,
          p.GetProperty("mcrh_lifecyclestate").GetInt32() switch { ProductDiscontinued => "Discontinued", ProductBlocked => "Blocked", _ => "Active" },
          p.GetProperty("mcrh_fnomodifiedatutc").GetDateTimeOffset());
      retrievedAt = p.GetProperty("mcrh_snapshotretrievedatutc").GetDateTimeOffset();
    }

    BatchSnapshot? batch = null;
    if (row.TryGetProperty("mcrh_batchsnapshotid", out var b) && b.ValueKind == JsonValueKind.Object)
    {
      batch = new BatchSnapshot(
          b.GetProperty("mcrh_legalentity").GetString()!, b.GetProperty("mcrh_itemnumber").GetString()!, b.GetProperty("mcrh_batchnumber").GetString()!,
          OptionalString(b, "mcrh_productionordernumber"),
          DateOnly.Parse(b.GetProperty("mcrh_manufacturingdate").GetString()![..10], CultureInfo.InvariantCulture),
          BatchStatusName(b.GetProperty("mcrh_qualitystatus").GetInt32()),
          OptionalString(b, "mcrh_salesordernumber"), OptionalString(b, "mcrh_customeraccountnumber"));
    }

    var attempts = 0;
    string? lastError = null;
    DateTimeOffset? nextAttempt = null;
    if (row.TryGetProperty("mcrh_qualitycomplaint_requests", out var requests) && requests.GetArrayLength() > 0)
    {
      var latest = requests[0];
      attempts = latest.GetProperty("mcrh_attemptcount").GetInt32();
      lastError = OptionalString(latest, "mcrh_lasterror");
      nextAttempt = latest.TryGetProperty("mcrh_nextattemptatutc", out var next) && next.ValueKind == JsonValueKind.String ? next.GetDateTimeOffset() : null;
    }

    return new ComplaintIntegrationStatus(
        row.GetProperty("mcrh_name").GetString()!, row.GetProperty("mcrh_legalentity").GetString()!,
        row.GetProperty("mcrh_itemnumber").GetString()!, OptionalString(row, "mcrh_batchnumber"),
        (IntegrationState)(row.GetProperty("mcrh_integrationstate").GetInt32() - 100000000),
        attempts, lastError, nextAttempt, product, batch, retrievedAt);
  }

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
        ifMatch: null,
        new BatchOperation(HttpMethod.Post, "mcrh_integrationfailures", failureBody));
  }

  private Task ApplyLifecycleAsync(string requestIdempotencyKey, int complaintState, Dictionary<string, object?> requestBody, CancellationToken cancellationToken, string? ifMatch = null, params BatchOperation[] precedingOperations) =>
      ApplyLifecycleAsync(requestIdempotencyKey, new Dictionary<string, object?> { ["mcrh_integrationstate"] = complaintState }, requestBody, cancellationToken, ifMatch, precedingOperations);

  /// <summary>Updates the integration request and its parent complaint in one Dataverse changeset.</summary>
  private Task ApplyLifecycleAsync(string requestIdempotencyKey, Dictionary<string, object?> complaintBody, Dictionary<string, object?> requestBody, CancellationToken cancellationToken, string? ifMatch = null, params BatchOperation[] precedingOperations)
  {
    var requestPath = $"mcrh_integrationrequests(mcrh_idempotencykey='{EscapeOData(requestIdempotencyKey)}')";
    var operations = new List<BatchOperation>(precedingOperations)
    {
      new(HttpMethod.Patch, requestPath, requestBody, ifMatch),
      new(HttpMethod.Patch, $"{requestPath}/mcrh_qualitycomplaintid", complaintBody),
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
          .Append(operation.IfMatch is null ? string.Empty : $"If-Match: {operation.IfMatch}\r\n")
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
        var (category, retryable) = PlatformException.Classify(status);
        throw new PlatformException(category, retryable, status, "Dataverse rejected an integration lifecycle transaction.");
      }
      offset = statusOffset + 3;
    }
    if (count != expectedCount)
      throw new PlatformException(FailureCategory.TransientPlatform, true, 500, "Dataverse returned an incomplete integration lifecycle transaction response.");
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
      throw new PlatformException(FailureCategory.Authentication, false, 500, "Dataverse authentication is unavailable.");
    }
    catch (AuthenticationFailedException)
    {
      throw new PlatformException(FailureCategory.Authentication, false, 500, "Dataverse authentication failed.");
    }
    catch (Azure.RequestFailedException)
    {
      throw new PlatformException(FailureCategory.TransientPlatform, true, 500, "The identity platform could not issue a Dataverse token.");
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
    var (category, retryable) = PlatformException.Classify(status);
    throw new PlatformException(category, retryable, status, safeMessage, response.Headers.RetryAfter?.Delta is { } delay ? (int)delay.TotalSeconds : null);
  }

  private static string EscapeOData(string value) => value.Replace("'", "''", StringComparison.Ordinal);
  private static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
  private static string? OptionalString(JsonElement row, string propertyName) =>
      row.TryGetProperty(propertyName, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

  private static int BatchStatusValue(string status) => status switch
  {
    "OnHold" => BatchOnHold,
    "InvestigationRequired" => BatchInvestigationRequired,
    "Released" => BatchReleased,
    _ => BatchAvailable,
  };

  private static string BatchStatusName(int value) => value switch
  {
    BatchOnHold => "OnHold",
    BatchInvestigationRequired => "InvestigationRequired",
    BatchReleased => "Released",
    _ => "Available",
  };

  private static string? ReadExpanded(JsonElement row, string propertyName) =>
      row.TryGetProperty("mcrh_qualitycomplaintid", out var complaint) && complaint.ValueKind == JsonValueKind.Object && complaint.TryGetProperty(propertyName, out var value)
          ? value.GetString()
          : null;


  private sealed record BatchOperation(HttpMethod Method, string RelativePath, Dictionary<string, object?> Body, string? IfMatch = null);
}
