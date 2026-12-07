using System.Net;
using System.Text;
using System.Text.Json;
using Azure.Core;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Simulation;

namespace Mcrh.Functions.Tests;

public sealed class DataverseWebApiClientTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 14, 0, 15, 0, TimeSpan.Zero);

  [Fact]
  public async Task Complaint_create_sends_only_intake_owned_fields()
  {
    var handler = new RecordingHttpHandler();
    var client = CreateClient(handler);
    var complaint = new ComplaintCreateModel(
        "QC-DEMO-001",
        "Synthetic Reporter",
        "synthetic.reporter@example.test",
        "Synthetic Manufacturing",
        "BE01",
        "PUMP-MX400",
        "SN-MX400-BE-001",
        "BATCH-260421",
        "Synthetic complaint for adapter projection testing.",
        PerceivedSeverity.Major,
        "Synthetic production impact.",
        true,
        "/support/quality",
        "correlation-intake-adapter",
        "intake-idempotency-001");

    var result = await client.CreateComplaintAsync(complaint, CancellationToken.None);

    Assert.False(result.Duplicate);
    var request = Assert.Single(handler.Requests);
    Assert.Equal(HttpMethod.Patch, request.Method);
    using var document = JsonDocument.Parse(request.Body);
    var actualFields = document.RootElement.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal).ToArray();
    var expectedFields = new[]
    {
      "mcrh_batchnumber",
      "mcrh_company",
      "mcrh_consentaccepted",
      "mcrh_correlationid",
      "mcrh_customerimpact",
      "mcrh_description",
      "mcrh_idempotencykey",
      "mcrh_itemnumber",
      "mcrh_legalentity",
      "mcrh_name",
      "mcrh_perceivedseverity",
      "mcrh_reporteremail",
      "mcrh_reportername",
      "mcrh_serialnumber",
      "mcrh_source",
      "mcrh_sourcepage",
    }.Order(StringComparer.Ordinal).ToArray();
    Assert.Equal(expectedFields, actualFields);
    Assert.DoesNotContain("mcrh_calculatedrisk", actualFields);
    Assert.DoesNotContain("mcrh_responsedueatutc", actualFields);
    Assert.DoesNotContain("mcrh_lifecycle", actualFields);
    Assert.DoesNotContain("mcrh_closurereadiness", actualFields);
    Assert.DoesNotContain("mcrh_integrationstate", actualFields);
  }

  [Fact]
  public async Task Attempt_start_and_completion_update_request_fields_and_parent_complaint_in_atomic_changesets()
  {
    var handler = new RecordingHttpHandler();
    var client = CreateClient(handler);

    await client.MarkIntegrationAttemptStartedAsync("IDEM-001", 2, Now, CancellationToken.None);
    await client.MarkIntegrationCompleteAsync("IDEM-001", 2, Now.AddMinutes(1), CancellationToken.None);

    Assert.Equal(2, handler.Requests.Count);
    var started = handler.Requests[0];
    Assert.Equal(HttpMethod.Post, started.Method);
    Assert.EndsWith("/api/data/v9.2/$batch", started.Uri.AbsoluteUri, StringComparison.Ordinal);
    Assert.Contains("multipart/mixed", started.ContentType, StringComparison.OrdinalIgnoreCase);
    Assert.Contains("mcrh_qualitycomplaintid", started.Body, StringComparison.Ordinal);
    Assert.Contains("mcrh_idempotencykey='IDEM-001'", started.Body, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_integrationstate\":100000002", started.Body, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_state\":100000002", started.Body, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_attemptcount\":2", started.Body, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_lastattemptatutc\":\"2026-07-14T00:15:00+00:00\"", started.Body, StringComparison.Ordinal);

    var completed = handler.Requests[1].Body;
    Assert.Contains("\"mcrh_integrationstate\":100000003", completed, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_state\":100000003", completed, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_attemptcount\":2", completed, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_completedatutc\":\"2026-07-14T00:16:00+00:00\"", completed, StringComparison.Ordinal);
    Assert.DoesNotContain("/api/data/v9.2/mcrh_qualitycomplaints(", completed, StringComparison.Ordinal);
  }

  [Theory]
  [InlineData(true, 100000001)]
  [InlineData(false, 100000004)]
  public async Task Failure_atomically_records_failure_attempt_and_parent_terminal_projection(bool retryable, int expectedState)
  {
    var handler = new RecordingHttpHandler();
    var client = CreateClient(handler);
    DateTimeOffset? nextAttempt = retryable ? Now.AddMinutes(2) : null;

    await client.RecordIntegrationFailureAsync(
        new IntegrationFailure("REQ-FAIL", "IDEM-FAIL", "correlation-failure", FailureCategory.TransientPlatform, retryable, 500, "Synthetic safe failure.", Now, 3, nextAttempt),
        CancellationToken.None);

    var request = Assert.Single(handler.Requests);
    Assert.Contains("POST /api/data/v9.2/mcrh_integrationfailures HTTP/1.1", request.Body, StringComparison.Ordinal);
    Assert.Contains("Failure-REQ-FAIL-3-20260714001500", request.Body, StringComparison.Ordinal);
    Assert.Contains("mcrh_idempotencykey='IDEM-FAIL'", request.Body, StringComparison.Ordinal);
    Assert.DoesNotContain("mcrh_idempotencykey='REQ-FAIL'", request.Body, StringComparison.Ordinal);
    Assert.Contains($"\"mcrh_integrationstate\":{expectedState}", request.Body, StringComparison.Ordinal);
    Assert.Contains($"\"mcrh_state\":{expectedState}", request.Body, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_attemptcount\":3", request.Body, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_lasterror\":\"Synthetic safe failure.\"", request.Body, StringComparison.Ordinal);
    if (retryable)
      Assert.Contains("\"mcrh_nextattemptatutc\":\"2026-07-14T00:17:00+00:00\"", request.Body, StringComparison.Ordinal);
    else
      Assert.Contains("\"mcrh_completedatutc\":\"2026-07-14T00:15:00+00:00\"", request.Body, StringComparison.Ordinal);
  }

  [Fact]
  public async Task Reconciliation_selects_due_pending_and_abandoned_in_progress_work_and_increments_attempt()
  {
    var handler = new RecordingHttpHandler
    {
      ResponseFactory = _ => JsonResponse("""
        {"value":[{"mcrh_name":"REQ-RECONCILE","mcrh_operation":100000000,"mcrh_correlationid":"correlation-reconcile","mcrh_idempotencykey":"IDEM-RECONCILE","mcrh_legalentity":"BE01","mcrh_attemptcount":3,"mcrh_lastattemptatutc":"2026-07-13T23:30:00Z","mcrh_qualitycomplaintid":{"mcrh_itemnumber":"PUMP-MX400","mcrh_batchnumber":"BATCH-260421","mcrh_serialnumber":"SN-MX400-BE-001"}}]}
        """),
    };
    var client = CreateClient(handler);

    var candidates = await client.GetReconciliationCandidatesAsync(Now.AddMinutes(-10), Now, CancellationToken.None);

    var candidate = Assert.Single(candidates);
    Assert.Equal(4, candidate.WorkItem.Attempt);
    Assert.Equal("REQ-RECONCILE", candidate.WorkItem.RequestReference);
    Assert.Equal("IDEM-RECONCILE", candidate.WorkItem.IdempotencyKey);
    var query = Uri.UnescapeDataString(Assert.Single(handler.Requests).Uri.Query);
    Assert.Contains("mcrh_state eq 100000001", query, StringComparison.Ordinal);
    Assert.Contains("mcrh_nextattemptatutc", query, StringComparison.Ordinal);
    Assert.Contains("mcrh_state eq 100000002", query, StringComparison.Ordinal);
  }

  [Fact]
  public async Task Atomic_lifecycle_batch_surfaces_an_inner_retryable_failure()
  {
    var handler = new RecordingHttpHandler
    {
      ResponseFactory = _ => new HttpResponseMessage(HttpStatusCode.OK)
      {
        Content = new StringContent("Content-Type: application/http\r\n\r\nHTTP/1.1 429 Too Many Requests\r\n", Encoding.UTF8, "multipart/mixed"),
      },
    };
    var client = CreateClient(handler);

    var exception = await Assert.ThrowsAsync<SimulationException>(() =>
        client.MarkIntegrationAttemptStartedAsync("IDEM-THROTTLED", 1, Now, CancellationToken.None));

    Assert.Equal(FailureCategory.Throttling, exception.Category);
    Assert.True(exception.Retryable);
  }

  private static DataverseWebApiClient CreateClient(RecordingHttpHandler handler)
  {
    var httpClient = new HttpClient(handler);
    var options = new McrhOptions
    {
      DataverseUrl = "https://placeholder.example.test",
      TenantId = "tenant-placeholder",
      ClientId = "client-placeholder",
      ClientSecret = "placeholder-secret",
      IsAzureHosted = true,
    };
    return new DataverseWebApiClient(httpClient, options, new StaticCredential());
  }

  private static HttpResponseMessage JsonResponse(string body) => new(HttpStatusCode.OK)
  {
    Content = new StringContent(body, Encoding.UTF8, "application/json"),
  };

  private sealed class StaticCredential : TokenCredential
  {
    private static readonly AccessToken AccessToken = new("unit-test-value", DateTimeOffset.MaxValue);

    public override AccessToken GetToken(TokenRequestContext requestContext, CancellationToken cancellationToken) => AccessToken;

    public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext requestContext, CancellationToken cancellationToken) => ValueTask.FromResult(AccessToken);
  }

  private sealed class RecordingHttpHandler : HttpMessageHandler
  {
    internal List<CapturedRequest> Requests { get; } = [];
    internal Func<HttpRequestMessage, HttpResponseMessage>? ResponseFactory { get; init; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
      Requests.Add(new CapturedRequest(
          request.Method,
          request.RequestUri!,
          request.Content?.Headers.ContentType?.ToString() ?? string.Empty,
          request.Content is null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken)));
      return ResponseFactory?.Invoke(request) ?? BatchSuccess(request);
    }

    private static HttpResponseMessage BatchSuccess(HttpRequestMessage request)
    {
      var requestBody = request.Content!.ReadAsStringAsync().GetAwaiter().GetResult();
      var operationCount = requestBody.Split("Content-Type: application/http", StringSplitOptions.None).Length - 1;
      var responseBody = string.Concat(Enumerable.Repeat("Content-Type: application/http\r\n\r\nHTTP/1.1 204 No Content\r\n", operationCount));
      return new HttpResponseMessage(HttpStatusCode.OK)
      {
        Content = new StringContent(responseBody, Encoding.UTF8, "multipart/mixed"),
      };
    }
  }

  private sealed record CapturedRequest(HttpMethod Method, Uri Uri, string ContentType, string Body);
}
