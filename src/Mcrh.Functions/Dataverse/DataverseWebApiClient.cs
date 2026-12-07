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

namespace Mcrh.Functions.Dataverse;

/// <summary>
/// Dataverse Web API client. Rows are addressed by alternate key; lifecycle changes to an
/// integration request and its complaint are written in one <c>$batch</c> changeset, guarded by
/// the request row's ETag.
/// </summary>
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
    var complaintPath = $"mcrh_qualitycomplaints(mcrh_source={PublicWebSource},mcrh_idempotencykey={Literal(complaint.IdempotencyKey)})";
    using var request = await CreateRequestAsync(HttpMethod.Patch, complaintPath, cancellationToken);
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

    using var response = await SendAsync(request, cancellationToken);
    if (response.StatusCode is HttpStatusCode.PreconditionFailed or HttpStatusCode.Conflict)
    {
      // Same idempotency key as an earlier submission: return that complaint's reference.
      using var existing = await GetJsonAsync($"{complaintPath}?$select=mcrh_name", "Dataverse could not read the existing complaint.", cancellationToken);
      return new ComplaintCreateResult(existing.RootElement.GetProperty("mcrh_name").GetString()!, true);
    }

    await EnsureSuccessAsync(response, "Dataverse rejected complaint creation.", cancellationToken);
    return new ComplaintCreateResult(complaint.ComplaintReference, false);
  }

  public async Task<IReadOnlyList<IntegrationWorkItem>> ClaimDueIntegrationRequestsAsync(DateTimeOffset nowUtc, DateTimeOffset staleClaimBeforeUtc, int maxCount, int maxAttempts, CancellationToken cancellationToken)
  {
    var filter = Uri.EscapeDataString(
        $"(mcrh_state eq {IntegrationPending} and (mcrh_nextattemptatutc eq null or mcrh_nextattemptatutc le {nowUtc.UtcDateTime:O})) " +
        $"or (mcrh_state eq {IntegrationInProgress} and mcrh_lastattemptatutc lt {staleClaimBeforeUtc.UtcDateTime:O})");
    using var document = await GetJsonAsync(
        "mcrh_integrationrequests?$select=mcrh_name,mcrh_operation,mcrh_correlationid,mcrh_idempotencykey,mcrh_legalentity,mcrh_attemptcount,_mcrh_qualitycomplaintid_value" +
        "&$expand=mcrh_qualitycomplaintid($select=mcrh_itemnumber,mcrh_batchnumber,mcrh_serialnumber)" +
        $"&$filter={filter}&$orderby=mcrh_nextattemptatutc asc&$top={maxCount}",
        "Dataverse outbox query failed.", cancellationToken);

    var claimed = new List<IntegrationWorkItem>();
    foreach (var row in document.RootElement.GetProperty("value").EnumerateArray())
    {
      var key = row.GetProperty("mcrh_idempotencykey").GetString()!;
      var lease = new Lease(row.GetProperty("@odata.etag").GetString()!, row.GetProperty("_mcrh_qualitycomplaintid_value").GetGuid());
      var attempt = (OptionalInt(row, "mcrh_attemptcount") ?? 0) + 1;
      var operationNumber = (OptionalInt(row, "mcrh_operation") ?? -1) - 100000000;
      try
      {
        // Rows that can never succeed are failed here instead of being claimed again and again.
        var reason = attempt > maxAttempts ? $"Gave up after {attempt - 1} attempts."
            : operationNumber != (int)IntegrationOperation.EnrichProductBatch ? "The integration operation is not supported."
            : null;
        if (reason is not null)
        {
          await ApplyLifecycleAsync(key, lease, IntegrationFailed, new Dictionary<string, object?>
          {
            ["mcrh_state"] = IntegrationFailed,
            ["mcrh_completedatutc"] = nowUtc,
            ["mcrh_lasterror"] = reason,
          }, cancellationToken);
          continue;
        }

        await ApplyLifecycleAsync(key, lease, IntegrationInProgress, new Dictionary<string, object?>
        {
          ["mcrh_state"] = IntegrationInProgress,
          ["mcrh_attemptcount"] = attempt,
          ["mcrh_lastattemptatutc"] = nowUtc,
          ["mcrh_nextattemptatutc"] = null,
          ["mcrh_lasterror"] = null,
        }, cancellationToken);
        claimed.Add(new IntegrationWorkItem(
            row.GetProperty("mcrh_name").GetString()!,
            IntegrationOperation.EnrichProductBatch,
            row.GetProperty("mcrh_correlationid").GetString()!,
            key,
            row.GetProperty("mcrh_legalentity").GetString()!,
            ReadExpanded(row, "mcrh_itemnumber") ?? string.Empty,
            ReadExpanded(row, "mcrh_batchnumber"),
            ReadExpanded(row, "mcrh_serialnumber"),
            attempt));
      }
      catch (PlatformException exception) when (exception.StatusCode == (int)HttpStatusCode.PreconditionFailed)
      {
        // Another dispatcher claimed the row after the query.
      }
      catch (PlatformException) when (claimed.Count > 0)
      {
        // Hand over what is already claimed; the rest is picked up on the next run.
        break;
      }
    }
    return claimed;
  }

  public async Task<bool> CompleteEnrichmentAsync(IntegrationWorkItem item, ProductSnapshot product, BatchSnapshot? batch, DateTimeOffset completedAtUtc, CancellationToken cancellationToken)
  {
    var lease = await CurrentLeaseAsync(item, cancellationToken);
    if (lease is null) return false;

    var productPath = $"mcrh_productsnapshots(mcrh_legalentity={Literal(product.LegalEntity)},mcrh_itemnumber={Literal(product.ItemNumber)})";
    await UpsertAsync(productPath, new Dictionary<string, object?>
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

    var complaintBody = new Dictionary<string, object?>
    {
      ["mcrh_integrationstate"] = IntegrationComplete,
      ["mcrh_productsnapshotid@odata.bind"] = "/" + productPath,
    };

    if (batch is not null)
    {
      var batchPath = $"mcrh_batchsnapshots(mcrh_legalentity={Literal(batch.LegalEntity)},mcrh_itemnumber={Literal(batch.ItemNumber)},mcrh_batchnumber={Literal(batch.BatchNumber)})";
      await UpsertAsync(batchPath, new Dictionary<string, object?>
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
      complaintBody["mcrh_batchsnapshotid@odata.bind"] = "/" + batchPath;
    }

    return await TryApplyLifecycleAsync(item.IdempotencyKey, lease, complaintBody, new Dictionary<string, object?>
    {
      ["mcrh_state"] = IntegrationComplete,
      ["mcrh_nextattemptatutc"] = null,
      ["mcrh_completedatutc"] = completedAtUtc,
      ["mcrh_lasterror"] = null,
    }, cancellationToken);
  }

  public async Task<bool> RecordIntegrationFailureAsync(IntegrationWorkItem item, IntegrationFailure failure, CancellationToken cancellationToken)
  {
    var lease = await CurrentLeaseAsync(item, cancellationToken);
    if (lease is null) return false;

    var state = failure.Retryable ? IntegrationPending : IntegrationFailed;
    var failureRow = new BatchOperation(HttpMethod.Post, "mcrh_integrationfailures", new Dictionary<string, object?>
    {
      ["mcrh_name"] = $"Failure-{item.RequestReference}-{item.Attempt}-{failure.OccurredAtUtc:yyyyMMddHHmmss}",
      ["mcrh_integrationrequestid@odata.bind"] = $"/mcrh_integrationrequests(mcrh_idempotencykey={Literal(item.IdempotencyKey)})",
      ["mcrh_qualitycomplaintid@odata.bind"] = $"/mcrh_qualitycomplaints({lease.ComplaintId})",
      ["mcrh_category"] = 100000000 + (int)failure.Category,
      ["mcrh_retryable"] = failure.Retryable,
      ["mcrh_httpstatus"] = failure.HttpStatus,
      ["mcrh_message"] = failure.SafeMessage,
      ["mcrh_firstoccurredatutc"] = failure.OccurredAtUtc,
      ["mcrh_lastoccurredatutc"] = failure.OccurredAtUtc,
      ["mcrh_resolved"] = false,
    });
    return await TryApplyLifecycleAsync(item.IdempotencyKey, lease, new Dictionary<string, object?> { ["mcrh_integrationstate"] = state }, new Dictionary<string, object?>
    {
      ["mcrh_state"] = state,
      ["mcrh_nextattemptatutc"] = failure.NextAttemptAtUtc,
      ["mcrh_completedatutc"] = failure.Retryable ? null : failure.OccurredAtUtc,
      ["mcrh_lasterror"] = failure.SafeMessage,
    }, cancellationToken, failureRow);
  }

  public async Task<ComplaintIntegrationStatus?> GetComplaintStatusAsync(string complaintReference, CancellationToken cancellationToken)
  {
    using var document = await GetJsonAsync(
        $"mcrh_qualitycomplaints(mcrh_name={Literal(complaintReference)})?$select=mcrh_name,mcrh_legalentity,mcrh_itemnumber,mcrh_batchnumber,mcrh_integrationstate" +
        "&$expand=mcrh_productsnapshotid($select=mcrh_legalentity,mcrh_itemnumber,mcrh_productname,mcrh_productfamily,mcrh_lifecyclestate,mcrh_fnomodifiedatutc,mcrh_snapshotretrievedatutc)," +
        "mcrh_batchsnapshotid($select=mcrh_legalentity,mcrh_itemnumber,mcrh_batchnumber,mcrh_productionordernumber,mcrh_manufacturingdate,mcrh_qualitystatus,mcrh_salesordernumber,mcrh_customeraccountnumber)," +
        "mcrh_qualitycomplaint_requests($select=mcrh_attemptcount,mcrh_lasterror,mcrh_nextattemptatutc;$orderby=createdon desc;$top=1)",
        "Dataverse complaint query failed.", cancellationToken, notFoundAsNull: true);
    if (document is null) return null;
    var row = document.RootElement;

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
      attempts = OptionalInt(latest, "mcrh_attemptcount") ?? 0;
      lastError = OptionalString(latest, "mcrh_lasterror");
      nextAttempt = latest.TryGetProperty("mcrh_nextattemptatutc", out var next) && next.ValueKind == JsonValueKind.String ? next.GetDateTimeOffset() : null;
    }

    return new ComplaintIntegrationStatus(
        row.GetProperty("mcrh_name").GetString()!, row.GetProperty("mcrh_legalentity").GetString()!,
        row.GetProperty("mcrh_itemnumber").GetString()!, OptionalString(row, "mcrh_batchnumber"),
        (IntegrationState)((OptionalInt(row, "mcrh_integrationstate") ?? IntegrationPending) - 100000000),
        attempts, lastError, nextAttempt, product, batch, retrievedAt);
  }

  /// <summary>
  /// Reads the request row and returns its ETag and complaint only if it is still InProgress at
  /// this work item's attempt. A late or duplicate message for an older attempt gets null.
  /// </summary>
  private async Task<Lease?> CurrentLeaseAsync(IntegrationWorkItem item, CancellationToken cancellationToken)
  {
    using var document = await GetJsonAsync(
        $"mcrh_integrationrequests(mcrh_idempotencykey={Literal(item.IdempotencyKey)})?$select=mcrh_state,mcrh_attemptcount,_mcrh_qualitycomplaintid_value",
        "Dataverse could not read the integration request.", cancellationToken, notFoundAsNull: true);
    if (document is null) return null;
    var row = document.RootElement;
    if (OptionalInt(row, "mcrh_state") != IntegrationInProgress || OptionalInt(row, "mcrh_attemptcount") != item.Attempt) return null;
    return new Lease(row.GetProperty("@odata.etag").GetString()!, row.GetProperty("_mcrh_qualitycomplaintid_value").GetGuid());
  }

  private async Task<bool> TryApplyLifecycleAsync(string requestKey, Lease lease, Dictionary<string, object?> complaintBody, Dictionary<string, object?> requestBody, CancellationToken cancellationToken, params BatchOperation[] precedingOperations)
  {
    try
    {
      await ApplyLifecycleAsync(requestKey, lease, complaintBody, requestBody, cancellationToken, precedingOperations);
      return true;
    }
    catch (PlatformException exception) when (exception.StatusCode == (int)HttpStatusCode.PreconditionFailed)
    {
      return false;
    }
  }

  private Task ApplyLifecycleAsync(string requestKey, Lease lease, int complaintState, Dictionary<string, object?> requestBody, CancellationToken cancellationToken) =>
      ApplyLifecycleAsync(requestKey, lease, new Dictionary<string, object?> { ["mcrh_integrationstate"] = complaintState }, requestBody, cancellationToken);

  /// <summary>Updates the request (only if its ETag is unchanged) and its complaint in one changeset.</summary>
  private Task ApplyLifecycleAsync(string requestKey, Lease lease, Dictionary<string, object?> complaintBody, Dictionary<string, object?> requestBody, CancellationToken cancellationToken, params BatchOperation[] precedingOperations)
  {
    var operations = new List<BatchOperation>(precedingOperations)
    {
      new(HttpMethod.Patch, $"mcrh_integrationrequests(mcrh_idempotencykey={Literal(requestKey)})", requestBody, lease.ETag),
      new(HttpMethod.Patch, $"mcrh_qualitycomplaints({lease.ComplaintId})", complaintBody),
    };
    return SendChangesetAsync(operations, cancellationToken);
  }

  private async Task SendChangesetAsync(IReadOnlyList<BatchOperation> operations, CancellationToken cancellationToken)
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
    using var response = await SendAsync(request, cancellationToken);

    // A failed changeset may come back with a 4xx/5xx outer status; the inner status says what went wrong.
    var responseBody = await response.Content.ReadAsStringAsync(cancellationToken);
    if (response.Content.Headers.ContentType?.MediaType == "multipart/mixed" || responseBody.Contains("HTTP/1.1 ", StringComparison.Ordinal))
    {
      EnsureBatchOperationsSucceeded(responseBody, operations.Count);
      return;
    }
    await EnsureSuccessAsync(response, "Dataverse rejected an integration lifecycle transaction.", cancellationToken);
    throw new PlatformException(FailureCategory.TransientPlatform, true, 502, "Dataverse returned an unexpected $batch response.");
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
      throw new PlatformException(FailureCategory.TransientPlatform, true, 502, "Dataverse returned an incomplete $batch response.");
  }

  /// <summary>Upsert by alternate key. Two workers creating the same snapshot at once is a harmless race: retry once.</summary>
  private async Task UpsertAsync(string relativePath, Dictionary<string, object?> body, CancellationToken cancellationToken)
  {
    for (var attempt = 1; ; attempt++)
    {
      using var request = await CreateRequestAsync(HttpMethod.Patch, relativePath, cancellationToken);
      request.Content = JsonContent.Create(body, options: McrhJson.Options);
      using var response = await SendAsync(request, cancellationToken);
      if (attempt == 1 && response.StatusCode is HttpStatusCode.PreconditionFailed or HttpStatusCode.Conflict) continue;
      await EnsureSuccessAsync(response, "Dataverse upsert failed.", cancellationToken);
      return;
    }
  }

  private async Task<JsonDocument?> GetJsonAsync(string relativePath, string safeMessage, CancellationToken cancellationToken, bool notFoundAsNull = false)
  {
    using var request = await CreateRequestAsync(HttpMethod.Get, relativePath, cancellationToken);
    using var response = await SendAsync(request, cancellationToken);
    if (notFoundAsNull && response.StatusCode == HttpStatusCode.NotFound) return null;
    await EnsureSuccessAsync(response, safeMessage, cancellationToken);
    try
    {
      return await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
    }
    catch (JsonException)
    {
      throw new PlatformException(FailureCategory.TransientPlatform, true, 502, "Dataverse returned an unreadable response.");
    }
  }

  private async Task<JsonDocument> GetJsonAsync(string relativePath, string safeMessage, CancellationToken cancellationToken) =>
      (await GetJsonAsync(relativePath, safeMessage, cancellationToken, notFoundAsNull: false))!;

  /// <summary>Network failures and timeouts become retryable platform failures.</summary>
  private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
  {
    try
    {
      return await httpClient.SendAsync(request, cancellationToken);
    }
    catch (HttpRequestException)
    {
      throw new PlatformException(FailureCategory.TransientPlatform, true, 503, "Dataverse could not be reached.");
    }
    catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
    {
      throw new PlatformException(FailureCategory.TransientPlatform, true, 504, "Dataverse did not respond in time.");
    }
  }

  private static TokenCredential CreateCredential(McrhOptions options)
  {
    if (options.ResolveDataverseMode() is DataverseConfigurationMode.ManagedIdentity)
      return new ManagedIdentityCredential(ManagedIdentityId.FromUserAssignedClientId(options.ClientId!));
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
    catch (AuthenticationFailedException exception) when (exception.InnerException is HttpRequestException or TaskCanceledException)
    {
      throw new PlatformException(FailureCategory.TransientPlatform, true, 503, "The identity platform could not be reached.");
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

  private static async Task EnsureSuccessAsync(HttpResponseMessage response, string safeMessage, CancellationToken cancellationToken)
  {
    if (response.IsSuccessStatusCode) return;
    _ = await response.Content.ReadAsStringAsync(cancellationToken);
    var status = (int)response.StatusCode;
    var (category, retryable) = PlatformException.Classify(status);
    throw new PlatformException(category, retryable, status, safeMessage, PlatformException.ParseRetryAfter(response.Headers.RetryAfter, DateTimeOffset.UtcNow));
  }

  /// <summary>
  /// An OData string literal for a key segment, percent-encoded. Request validation restricts key
  /// values to letters, digits, space, '.', '_' and '-', which Dataverse accepts in key URLs.
  /// </summary>
  internal static string Literal(string value) => "'" + Uri.EscapeDataString(value.Replace("'", "''", StringComparison.Ordinal)) + "'";

  private static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

  private static string? OptionalString(JsonElement row, string propertyName) =>
      row.TryGetProperty(propertyName, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

  private static int? OptionalInt(JsonElement row, string propertyName) =>
      row.TryGetProperty(propertyName, out var value) && value.ValueKind == JsonValueKind.Number ? value.GetInt32() : null;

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
      row.TryGetProperty("mcrh_qualitycomplaintid", out var complaint) && complaint.ValueKind == JsonValueKind.Object
          ? OptionalString(complaint, propertyName)
          : null;

  private sealed record Lease(string ETag, Guid ComplaintId);

  private sealed record BatchOperation(HttpMethod Method, string RelativePath, Dictionary<string, object?> Body, string? IfMatch = null);
}
