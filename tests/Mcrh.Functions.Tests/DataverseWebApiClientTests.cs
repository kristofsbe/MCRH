using System.Net;
using System.Text;
using System.Text.Json;
using Azure.Core;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;

namespace Mcrh.Functions.Tests;

/// <summary>
/// The Web API client against a scripted HTTP handler. These tests pin the requests we send;
/// they cannot prove Dataverse accepts them, which only a real environment can.
/// </summary>
public sealed class DataverseWebApiClientTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 14, 0, 15, 0, TimeSpan.Zero);
  private static readonly Guid ComplaintId = Guid.Parse("4b3c2d1e-0000-4000-8000-000000000001");
  private const string RequestKey = "mcrh-enrich-product-batch-abc123";

  [Fact]
  public async Task Complaint_create_sends_only_intake_owned_fields()
  {
    var handler = new ScriptedHandler(_ => Status(HttpStatusCode.NoContent));
    var result = await CreateClient(handler).CreateComplaintAsync(Complaint("intake-key-001"), CancellationToken.None);

    Assert.Equal(("QC-20260714-0A1B2C3D", false), (result.ComplaintReference, result.Duplicate));
    var request = Assert.Single(handler.Requests);
    Assert.Equal(HttpMethod.Patch, request.Method);
    Assert.EndsWith("mcrh_qualitycomplaints(mcrh_source=100000002,mcrh_idempotencykey='intake-key-001')", Uri.UnescapeDataString(request.Uri.AbsolutePath), StringComparison.Ordinal);
    Assert.Equal("*", request.Headers["If-None-Match"]);
    using var document = JsonDocument.Parse(request.Body);
    var fields = document.RootElement.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal).ToArray();
    Assert.Equal(new[]
    {
      "mcrh_batchnumber", "mcrh_company", "mcrh_consentaccepted", "mcrh_correlationid", "mcrh_customerimpact",
      "mcrh_description", "mcrh_idempotencykey", "mcrh_itemnumber", "mcrh_legalentity", "mcrh_name",
      "mcrh_perceivedseverity", "mcrh_reporteremail", "mcrh_reportername", "mcrh_serialnumber", "mcrh_source", "mcrh_sourcepage",
    }, fields);
  }

  [Fact]
  public async Task A_duplicate_create_returns_the_reference_of_the_existing_complaint()
  {
    var handler = new ScriptedHandler(request => request.Method == HttpMethod.Patch
        ? Status(HttpStatusCode.PreconditionFailed)
        : Json("""{"mcrh_name":"QC-20260713-99999999"}"""));

    var result = await CreateClient(handler).CreateComplaintAsync(Complaint("intake-key-001"), CancellationToken.None);

    Assert.Equal(("QC-20260713-99999999", true), (result.ComplaintReference, result.Duplicate));
    Assert.Contains("$select=mcrh_name", Uri.UnescapeDataString(handler.Requests[1].Uri.Query), StringComparison.Ordinal);
  }

  [Fact]
  public async Task Claiming_uses_if_match_patches_the_complaint_by_id_and_skips_rows_claimed_elsewhere()
  {
    var handler = new ScriptedHandler(request =>
    {
      if (request.Method == HttpMethod.Get)
        return Json($$"""
          {"value":[
            {{Row("REQ-1", "IDEM-1", attempts: 0, etag: "101", item: "PUMP-MX400", batch: "BATCH-260421")}},
            {{Row("REQ-2", "IDEM-2", attempts: 2, etag: "202", item: "VALVE-V100")}}
          ]}
          """);
      return request.Body.Contains("IDEM-2", StringComparison.Ordinal) ? BatchResponse(412, 204) : BatchResponse(204, 204);
    });

    var claimed = await CreateClient(handler).ClaimDueIntegrationRequestsAsync(Now, Now.AddMinutes(-5), 20, 5, CancellationToken.None);

    var item = Assert.Single(claimed);
    Assert.Equal(("REQ-1", 1, "BATCH-260421"), (item.RequestReference, item.Attempt, item.BatchNumber));
    var query = Uri.UnescapeDataString(handler.Requests[0].Uri.Query);
    Assert.Contains("mcrh_state eq 100000001 and (mcrh_nextattemptatutc eq null or mcrh_nextattemptatutc le 2026-07-14T00:15:00", query, StringComparison.Ordinal);
    Assert.Contains("mcrh_state eq 100000002 and mcrh_lastattemptatutc lt 2026-07-14T00:10:00", query, StringComparison.Ordinal);
    Assert.Contains("$top=20", query, StringComparison.Ordinal);
    var claim = handler.Requests[1].Body;
    Assert.Contains("If-Match: W/\"101\"", claim, StringComparison.Ordinal);
    Assert.Contains($"PATCH /api/data/v9.2/mcrh_qualitycomplaints({ComplaintId}) HTTP/1.1", claim, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_attemptcount\":1", claim, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_integrationstate\":100000002", claim, StringComparison.Ordinal);
  }

  [Fact]
  public async Task A_row_that_used_all_attempts_is_failed_instead_of_claimed()
  {
    var handler = new ScriptedHandler(request => request.Method == HttpMethod.Get
        ? Json($$"""{"value":[{{Row("REQ-1", "IDEM-1", attempts: 5, etag: "7", item: "PUMP-MX400")}}]}""")
        : BatchResponse(204, 204));

    var claimed = await CreateClient(handler).ClaimDueIntegrationRequestsAsync(Now, Now.AddMinutes(-5), 20, 5, CancellationToken.None);

    Assert.Empty(claimed);
    Assert.Contains("\"mcrh_state\":100000004", handler.Requests[1].Body, StringComparison.Ordinal);
    Assert.Contains("Gave up after 5 attempts.", handler.Requests[1].Body, StringComparison.Ordinal);
  }

  [Fact]
  public async Task Completing_upserts_snapshots_by_alternate_key_and_links_them_to_the_complaint()
  {
    var handler = new ScriptedHandler(request => request.Method == HttpMethod.Get
        ? Lease(state: 100000002, attempts: 2)
        : request.Method == HttpMethod.Patch ? Status(HttpStatusCode.NoContent) : BatchResponse(204, 204));
    var data = new StubSimulatorDataRepository();

    var completed = await CreateClient(handler).CompleteEnrichmentAsync(WorkItem(attempt: 2), data.Product!, data.Batch, Now, CancellationToken.None);

    Assert.True(completed);
    Assert.Equal(4, handler.Requests.Count);
    Assert.EndsWith("mcrh_productsnapshots(mcrh_legalentity='BE01',mcrh_itemnumber='PUMP-MX400')", Uri.UnescapeDataString(handler.Requests[1].Uri.AbsolutePath), StringComparison.Ordinal);
    Assert.EndsWith("mcrh_batchsnapshots(mcrh_legalentity='BE01',mcrh_itemnumber='PUMP-MX400',mcrh_batchnumber='BATCH-260421')", Uri.UnescapeDataString(handler.Requests[2].Uri.AbsolutePath), StringComparison.Ordinal);
    var changeset = handler.Requests[3].Body.Replace("\\u0027", "'", StringComparison.Ordinal);
    Assert.Contains("If-Match: W/\"55\"", changeset, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_productsnapshotid@odata.bind\":\"/mcrh_productsnapshots(mcrh_legalentity='BE01',mcrh_itemnumber='PUMP-MX400')\"", changeset, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_batchsnapshotid@odata.bind\":", changeset, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_integrationstate\":100000003", changeset, StringComparison.Ordinal);
  }

  [Theory]
  [InlineData(100000003, 2)] // already Complete
  [InlineData(100000002, 3)] // a newer attempt owns the request
  public async Task A_superseded_attempt_writes_nothing(int state, int attempts)
  {
    var handler = new ScriptedHandler(_ => Lease(state, attempts));
    var data = new StubSimulatorDataRepository();
    var client = CreateClient(handler);

    Assert.False(await client.CompleteEnrichmentAsync(WorkItem(attempt: 2), data.Product!, data.Batch, Now, CancellationToken.None));
    Assert.False(await client.RecordIntegrationFailureAsync(WorkItem(attempt: 2), Failure(retryable: true), CancellationToken.None));
    Assert.All(handler.Requests, request => Assert.Equal(HttpMethod.Get, request.Method));
  }

  [Theory]
  [InlineData(true, 100000001)]
  [InlineData(false, 100000004)]
  public async Task A_failure_writes_a_failure_row_and_updates_request_and_complaint_atomically(bool retryable, int expectedState)
  {
    var handler = new ScriptedHandler(request => request.Method == HttpMethod.Get ? Lease(100000002, 3) : BatchResponse(204, 204, 204));

    Assert.True(await CreateClient(handler).RecordIntegrationFailureAsync(WorkItem(attempt: 3), Failure(retryable), CancellationToken.None));

    var changeset = handler.Requests[1].Body.Replace("\\u0027", "'", StringComparison.Ordinal);
    Assert.Contains("POST /api/data/v9.2/mcrh_integrationfailures HTTP/1.1", changeset, StringComparison.Ordinal);
    Assert.Contains("\"mcrh_name\":\"Failure-REQ-1-3-20260714001500\"", changeset, StringComparison.Ordinal);
    Assert.Contains($"\"mcrh_integrationrequestid@odata.bind\":\"/mcrh_integrationrequests(mcrh_idempotencykey='{RequestKey}')\"", changeset, StringComparison.Ordinal);
    Assert.Contains($"\"mcrh_qualitycomplaintid@odata.bind\":\"/mcrh_qualitycomplaints({ComplaintId})\"", changeset, StringComparison.Ordinal);
    Assert.Contains($"\"mcrh_integrationstate\":{expectedState}", changeset, StringComparison.Ordinal);
    Assert.Contains($"\"mcrh_state\":{expectedState}", changeset, StringComparison.Ordinal);
  }

  [Fact]
  public async Task An_inner_429_is_reported_even_when_the_outer_batch_status_is_an_error()
  {
    var handler = new ScriptedHandler(request => request.Method == HttpMethod.Get
        ? Lease(100000002, 1)
        : new HttpResponseMessage(HttpStatusCode.BadRequest) { Content = new StringContent("--b\r\nContent-Type: application/http\r\n\r\nHTTP/1.1 429 Too Many Requests\r\n--b--", Encoding.UTF8, "multipart/mixed") });

    var exception = await Assert.ThrowsAsync<PlatformException>(() =>
        CreateClient(handler).RecordIntegrationFailureAsync(WorkItem(attempt: 1), Failure(retryable: true), CancellationToken.None));

    Assert.Equal((FailureCategory.Throttling, true), (exception.Category, exception.Retryable));
  }

  [Fact]
  public async Task A_connection_failure_is_a_retryable_platform_failure()
  {
    var handler = new ScriptedHandler(_ => throw new HttpRequestException("connection refused"));

    var exception = await Assert.ThrowsAsync<PlatformException>(() => CreateClient(handler).GetComplaintStatusAsync("QC-1", CancellationToken.None));

    Assert.Equal((FailureCategory.TransientPlatform, true), (exception.Category, exception.Retryable));
  }

  [Fact]
  public void Key_literals_double_quotes_and_percent_encode()
  {
    Assert.Equal("'A%20B''s'", DataverseWebApiClient.Literal("A B's").Replace("%27%27", "''", StringComparison.Ordinal));
    Assert.Equal("'mcrh-enrich-product-batch-ab12'", DataverseWebApiClient.Literal("mcrh-enrich-product-batch-ab12"));
  }

  private static string Row(string reference, string key, int attempts, string etag, string item, string? batch = null)
  {
    var complaint = batch is null
        ? $"{{\"mcrh_itemnumber\":\"{item}\"}}"
        : $"{{\"mcrh_itemnumber\":\"{item}\",\"mcrh_batchnumber\":\"{batch}\"}}";
    return $$"""{"@odata.etag":"W/\"{{etag}}\"","mcrh_name":"{{reference}}","mcrh_operation":100000000,"mcrh_correlationid":"corr","mcrh_idempotencykey":"{{key}}","mcrh_legalentity":"BE01","mcrh_attemptcount":{{attempts}},"_mcrh_qualitycomplaintid_value":"{{ComplaintId}}","mcrh_qualitycomplaintid":{{complaint}}}""";
  }

  private static HttpResponseMessage Lease(int state, int attempts) =>
      Json($$"""{"@odata.etag":"W/\"55\"","mcrh_state":{{state}},"mcrh_attemptcount":{{attempts}},"_mcrh_qualitycomplaintid_value":"{{ComplaintId}}"}""");

  private static IntegrationWorkItem WorkItem(int attempt) =>
      new("REQ-1", IntegrationOperation.EnrichProductBatch, "corr", RequestKey, "BE01", "PUMP-MX400", "BATCH-260421", null, attempt);

  private static IntegrationFailure Failure(bool retryable) =>
      new(FailureCategory.TransientPlatform, retryable, 503, "Synthetic safe failure.", Now, retryable ? Now.AddMinutes(2) : null);

  private static ComplaintCreateModel Complaint(string idempotencyKey) => new(
      "QC-20260714-0A1B2C3D", "Synthetic Reporter", "synthetic.reporter@example.test", "Synthetic Manufacturing", "BE01", "PUMP-MX400",
      "SN-MX400-BE-001", "BATCH-260421", "Synthetic complaint.", PerceivedSeverity.Major, "Synthetic impact.", true, "/", "corr", idempotencyKey);

  private static HttpResponseMessage Status(HttpStatusCode status) => new(status);

  private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

  private static HttpResponseMessage BatchResponse(params int[] statuses) => new(HttpStatusCode.OK)
  {
    Content = new StringContent(
        string.Concat(statuses.Select(status => $"--b\r\nContent-Type: application/http\r\n\r\nHTTP/1.1 {status} Status\r\n")) + "--b--",
        Encoding.UTF8, "multipart/mixed"),
  };

  private static DataverseWebApiClient CreateClient(ScriptedHandler handler) => new(
      new HttpClient(handler),
      new McrhOptions { DataverseUrl = "https://placeholder.example.test", TenantId = "tenant", ClientId = "client", ClientSecret = "secret", IsAzureHosted = true },
      new StaticCredential());

  private sealed class StaticCredential : TokenCredential
  {
    private static readonly AccessToken Token = new("unit-test-value", DateTimeOffset.MaxValue);
    public override AccessToken GetToken(TokenRequestContext requestContext, CancellationToken cancellationToken) => Token;
    public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext requestContext, CancellationToken cancellationToken) => ValueTask.FromResult(Token);
  }

  private sealed record CapturedRequest(HttpMethod Method, Uri Uri, IReadOnlyDictionary<string, string> Headers, string Body);

  private sealed class ScriptedHandler(Func<CapturedRequest, HttpResponseMessage> respond) : HttpMessageHandler
  {
    internal List<CapturedRequest> Requests { get; } = [];

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
      var headers = request.Headers.ToDictionary(header => header.Key, header => string.Join(",", header.Value), StringComparer.OrdinalIgnoreCase);
      var captured = new CapturedRequest(request.Method, request.RequestUri!, headers, request.Content is null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken));
      Requests.Add(captured);
      return respond(captured);
    }
  }
}
