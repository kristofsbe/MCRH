using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Contracts;

namespace Mcrh.Functions.Infrastructure;

/// <summary>
/// A classified failure whose message is safe to return to callers and store in Dataverse.
/// Retryable failures (throttling, transient platform errors) are retried by the outbox;
/// the others end the integration request in the Failed state.
/// </summary>
public sealed class PlatformException : Exception
{
  public PlatformException(FailureCategory category, bool retryable, int statusCode, string safeMessage, int? retryAfterSeconds = null)
      : base(safeMessage)
  {
    Category = category;
    Retryable = retryable;
    StatusCode = statusCode;
    SafeMessage = safeMessage;
    RetryAfterSeconds = retryAfterSeconds;
  }

  public FailureCategory Category { get; }
  public bool Retryable { get; }
  public int StatusCode { get; }
  public string SafeMessage { get; }
  public int? RetryAfterSeconds { get; }

  public static (FailureCategory Category, bool Retryable) Classify(int status) => status switch
  {
    401 => (FailureCategory.Authentication, false),
    403 => (FailureCategory.Authorization, false),
    404 => (FailureCategory.NotFound, false),
    409 => (FailureCategory.Duplicate, false),
    429 => (FailureCategory.Throttling, true),
    408 or >= 500 => (FailureCategory.TransientPlatform, true),
    _ => (FailureCategory.PermanentContract, false),
  };
}
