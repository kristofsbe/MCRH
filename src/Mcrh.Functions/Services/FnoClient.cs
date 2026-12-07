using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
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
  // Responses from another system may carry extra members (e.g. @odata.etag); ignore them.
  private static readonly System.Text.Json.JsonSerializerOptions ResponseJson = new(McrhJson.Options)
  {
    UnmappedMemberHandling = System.Text.Json.Serialization.JsonUnmappedMemberHandling.Skip,
  };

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
    using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(new Uri(options.FnoBaseUrl!.TrimEnd('/') + "/"), relativePath));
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
        try
        {
          return await response.Content.ReadFromJsonAsync<T>(ResponseJson, cancellationToken)
              ?? throw new PlatformException(FailureCategory.PermanentContract, false, 502, "The F&O API returned an empty body.");
        }
        catch (JsonException)
        {
          throw new PlatformException(FailureCategory.PermanentContract, false, 502, "The F&O API returned a body that does not match the contract.");
        }
        catch (IOException)
        {
          throw new PlatformException(FailureCategory.TransientPlatform, true, 503, "The F&O API response could not be read.");
        }
      }

      var status = (int)response.StatusCode;
      var (category, retryable) = PlatformException.Classify(status);
      // The API can mark a server error as permanent with its problem code.
      if (await ProblemCodeAsync(response, cancellationToken) == "PERMANENT_CONTRACT")
        (category, retryable) = (FailureCategory.PermanentContract, false);
      throw new PlatformException(category, retryable, status, SafeMessage(status), PlatformException.ParseRetryAfter(response.Headers.RetryAfter, DateTimeOffset.UtcNow));
    }
  }

  private static async Task<string?> ProblemCodeAsync(HttpResponseMessage response, CancellationToken cancellationToken)
  {
    try
    {
      var problem = await response.Content.ReadFromJsonAsync<ProblemDetails>(ResponseJson, cancellationToken);
      return problem?.Code;
    }
    catch (Exception exception) when (exception is JsonException or IOException or NotSupportedException or InvalidOperationException)
    {
      return null;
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
