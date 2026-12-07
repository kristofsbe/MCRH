using System.Net;
using System.Net.Http.Json;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;

namespace Mcrh.Functions.Services;

/// <summary>Read side of the F&amp;O API that the integration processor needs.</summary>
public interface IFnoClient
{
  Task<ProductSnapshot> GetProductAsync(string legalEntity, string itemNumber, string correlationId, CancellationToken cancellationToken);
  Task<BatchSnapshot> GetBatchAsync(string legalEntity, string itemNumber, string batchNumber, string correlationId, CancellationToken cancellationToken);
}

/// <summary>
/// Calls the simulator's F&amp;O API (<c>/api/fno/...</c>) over HTTP; locally the base URL points at
/// this same Functions app. A real F&amp;O custom service (see <c>fno-reference/</c>) is called with
/// POST and an Entra ID token, so it would get its own <see cref="IFnoClient"/> implementation.
/// HTTP status codes are classified into retryable and permanent <see cref="PlatformException"/>s;
/// the client itself never retries.
/// </summary>
public sealed class HttpFnoClient : IFnoClient
{
  private readonly HttpClient http;
  private readonly McrhOptions options;

  public HttpFnoClient(HttpClient http, McrhOptions options)
  {
    this.http = http;
    this.options = options;
  }

  public Task<ProductSnapshot> GetProductAsync(string legalEntity, string itemNumber, string correlationId, CancellationToken cancellationToken) =>
      GetAsync<ProductSnapshot>($"api/fno/{Escape(legalEntity)}/products/{Escape(itemNumber)}", correlationId, cancellationToken);

  public Task<BatchSnapshot> GetBatchAsync(string legalEntity, string itemNumber, string batchNumber, string correlationId, CancellationToken cancellationToken) =>
      GetAsync<BatchSnapshot>($"api/fno/{Escape(legalEntity)}/products/{Escape(itemNumber)}/batches/{Escape(batchNumber)}", correlationId, cancellationToken);

  private async Task<T> GetAsync<T>(string relativePath, string correlationId, CancellationToken cancellationToken)
  {
    using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(new Uri(options.FnoBaseUrl.TrimEnd('/') + "/"), relativePath));
    request.Headers.TryAddWithoutValidation("x-correlation-id", correlationId);
    if (McrhOptions.IsConfigured(options.FnoFunctionKey))
      request.Headers.TryAddWithoutValidation("x-functions-key", options.FnoFunctionKey);

    HttpResponseMessage response;
    try
    {
      response = await http.SendAsync(request, cancellationToken);
    }
    catch (HttpRequestException)
    {
      throw new PlatformException(FailureCategory.TransientPlatform, true, 503, "The F&O API could not be reached.");
    }
    catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
    {
      throw new PlatformException(FailureCategory.TransientPlatform, true, 504, "The F&O API did not respond in time.");
    }

    using (response)
    {
      if (response.StatusCode == HttpStatusCode.OK)
      {
        return await response.Content.ReadFromJsonAsync<T>(McrhJson.Options, cancellationToken)
            ?? throw new PlatformException(FailureCategory.PermanentContract, false, 502, "The F&O API returned an empty body.");
      }

      var status = (int)response.StatusCode;
      var (category, retryable) = PlatformException.Classify(status);
      var retryAfter = response.Headers.RetryAfter?.Delta is { } delta ? (int?)Math.Ceiling(delta.TotalSeconds) : null;
      throw new PlatformException(category, retryable, status, SafeMessage(status), retryAfter);
    }
  }

  private static string SafeMessage(int status) => status switch
  {
    404 => "The product or batch does not exist in F&O for this legal entity.",
    429 => "F&O throttled the request.",
    401 or 403 => "The F&O API rejected the credentials.",
    >= 500 => "The F&O API returned a server error.",
    _ => $"The F&O API rejected the request (HTTP {status}).",
  };

  private static string Escape(string value) => Uri.EscapeDataString(value);
}
