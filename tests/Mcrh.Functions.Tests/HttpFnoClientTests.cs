using System.Net;
using System.Text;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;

namespace Mcrh.Functions.Tests;

public sealed class HttpFnoClientTests
{
  [Fact]
  public async Task Reads_a_product_and_sends_correlation_and_function_key()
  {
    HttpRequestMessage? sent = null;
    var client = Create(request =>
    {
      sent = request;
      return Json(HttpStatusCode.OK, """{"legalEntity":"BE01","itemNumber":"PUMP-MX400","productName":"MX400 Process Pump","productFamily":"Industrial Pumps","lifecycleState":"Active","modifiedAtUtc":"2026-07-10T08:00:00Z"}""");
    });

    var product = await client.GetProductAsync("BE01", "PUMP-MX400", "corr-1", CancellationToken.None);

    Assert.Equal("MX400 Process Pump", product.ProductName);
    Assert.Equal("http://fno.example.test/api/fno/BE01/products/PUMP-MX400", sent!.RequestUri!.ToString());
    Assert.Equal("corr-1", sent.Headers.GetValues("x-correlation-id").Single());
    Assert.Equal("unit-test-key", sent.Headers.GetValues("x-functions-key").Single());
  }

  [Fact]
  public async Task A_429_is_retryable_and_carries_retry_after()
  {
    var client = Create(_ =>
    {
      var response = Json(HttpStatusCode.TooManyRequests, "{}");
      response.Headers.RetryAfter = new System.Net.Http.Headers.RetryConditionHeaderValue(TimeSpan.FromSeconds(2));
      return response;
    });

    var exception = await Assert.ThrowsAsync<PlatformException>(() => client.GetProductAsync("BE01", "SENSOR-S200", "corr-1", CancellationToken.None));

    Assert.Equal((FailureCategory.Throttling, true, 429, (int?)2), (exception.Category, exception.Retryable, exception.StatusCode, exception.RetryAfterSeconds));
  }

  [Theory]
  [InlineData(HttpStatusCode.NotFound, FailureCategory.NotFound, false)]
  [InlineData(HttpStatusCode.BadRequest, FailureCategory.PermanentContract, false)]
  [InlineData(HttpStatusCode.Unauthorized, FailureCategory.Authentication, false)]
  [InlineData(HttpStatusCode.ServiceUnavailable, FailureCategory.TransientPlatform, true)]
  public async Task Status_codes_are_classified(HttpStatusCode status, FailureCategory category, bool retryable)
  {
    var client = Create(_ => Json(status, "{}"));

    var exception = await Assert.ThrowsAsync<PlatformException>(() => client.GetBatchAsync("BE01", "PUMP-MX400", "BATCH-1", "corr-1", CancellationToken.None));

    Assert.Equal((category, retryable), (exception.Category, exception.Retryable));
  }

  [Fact]
  public async Task Extra_members_in_a_response_are_ignored()
  {
    var client = Create(_ => Json(HttpStatusCode.OK, """{"@odata.etag":"W/\"1\"","legalEntity":"BE01","itemNumber":"PUMP-MX400","productName":"P","productFamily":"F","lifecycleState":"Active","modifiedAtUtc":"2026-07-10T08:00:00Z","newField":1}"""));

    Assert.Equal("P", (await client.GetProductAsync("BE01", "PUMP-MX400", "corr-1", CancellationToken.None)).ProductName);
  }

  [Fact]
  public async Task A_body_that_does_not_match_the_contract_is_permanent()
  {
    var client = Create(_ => Json(HttpStatusCode.OK, "not json"));

    var exception = await Assert.ThrowsAsync<PlatformException>(() => client.GetProductAsync("BE01", "PUMP-MX400", "corr-1", CancellationToken.None));

    Assert.Equal((FailureCategory.PermanentContract, false), (exception.Category, exception.Retryable));
  }

  [Fact]
  public async Task A_server_error_marked_permanent_by_its_problem_code_is_not_retried()
  {
    var client = Create(_ => Json(HttpStatusCode.InternalServerError, """{"type":"t","title":"t","status":500,"code":"PERMANENT_CONTRACT","correlationId":"c"}"""));

    var exception = await Assert.ThrowsAsync<PlatformException>(() => client.GetProductAsync("BE01", "PUMP-MX400", "corr-1", CancellationToken.None));

    Assert.False(exception.Retryable);
  }

  [Fact]
  public async Task A_connection_failure_is_transient()
  {
    var client = Create(_ => throw new HttpRequestException("connection refused"));

    var exception = await Assert.ThrowsAsync<PlatformException>(() => client.GetProductAsync("BE01", "PUMP-MX400", "corr-1", CancellationToken.None));

    Assert.True(exception.Retryable);
    Assert.DoesNotContain("refused", exception.SafeMessage, StringComparison.Ordinal);
  }

  private static HttpFnoClient Create(Func<HttpRequestMessage, HttpResponseMessage> respond) =>
      new(new HttpClient(new DelegateHandler(respond)), new McrhOptions { FnoBaseUrl = "http://fno.example.test", FnoFunctionKey = "unit-test-key" });

  private static HttpResponseMessage Json(HttpStatusCode status, string body) =>
      new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

  private sealed class DelegateHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
  {
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => Task.FromResult(respond(request));
  }
}
