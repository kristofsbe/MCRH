using System.Net.Mail;
using System.Text.RegularExpressions;
using Mcrh.Functions.Contracts;

namespace Mcrh.Functions.Validation;

public static partial class RequestValidator
{
  public static IReadOnlyList<string> Validate(PublicComplaintRequest request)
  {
    var errors = new List<string>();
    // Limits match the Dataverse column sizes of mcrh_qualitycomplaint.
    Required(errors, request.ReporterName, "reporterName", 100);
    if (string.IsNullOrWhiteSpace(request.ReporterEmail) || request.ReporterEmail.Length > 100 || !IsEmail(request.ReporterEmail))
      errors.Add("reporterEmail must be a valid email address of at most 100 characters.");
    Optional(errors, request.Company, "company", 100);
    LegalEntity(errors, request.LegalEntity);
    Key(errors, request.ItemNumber, "itemNumber", required: true);
    Key(errors, request.SerialNumber, "serialNumber", required: false);
    Key(errors, request.BatchNumber, "batchNumber", required: false);
    Required(errors, request.Description, "description", 2000, 10);
    if (request.PerceivedSeverity is null) errors.Add("perceivedSeverity is required.");
    Optional(errors, request.CustomerImpact, "customerImpact", 2000);
    if (request.ConsentAccepted is not true) errors.Add("consentAccepted must be true.");
    Required(errors, request.SourcePage, "sourcePage", 100);
    return errors;
  }

  public static IReadOnlyList<string> Validate(QualityInvestigationCommand request)
  {
    var errors = new List<string>();
    Required(errors, request.ComplaintReference, "complaintReference", 200);
    Key(errors, request.ItemNumber, "itemNumber", required: true);
    Key(errors, request.BatchNumber, "batchNumber", required: false);
    Key(errors, request.SerialNumber, "serialNumber", required: false);
    Required(errors, request.Reason, "reason", 2000);
    if (request.RequestedAtUtc is null) errors.Add("requestedAtUtc is required.");
    return errors;
  }

  public static IReadOnlyList<string> Validate(ReplacementOrderCommand request)
  {
    var errors = new List<string>();
    Required(errors, request.ComplaintReference, "complaintReference", 200);
    Key(errors, request.ItemNumber, "itemNumber", required: true);
    if (request.Quantity is null || request.Quantity <= 0) errors.Add("quantity must be greater than zero.");
    Required(errors, request.CustomerAccountNumber, "customerAccountNumber", 100);
    if (!string.IsNullOrEmpty(request.ShipToCountryCode) && !CountryCodeRegex().IsMatch(request.ShipToCountryCode))
      errors.Add("shipToCountryCode must contain two uppercase letters.");
    if (request.RequestedAtUtc is null) errors.Add("requestedAtUtc is required.");
    return errors;
  }

  public static IReadOnlyList<string> Validate(SimulatedEventRequest request)
  {
    var errors = new List<string>();
    Required(errors, request.ExternalEventId, "externalEventId", 100);
    if (request.EventType is not ("QualityOrderUpdated" or "BatchStatusChanged" or "ReplacementOrderUpdated"))
      errors.Add("eventType is not supported.");
    LegalEntity(errors, request.LegalEntity);
    if (request.OccurredAtUtc is null) errors.Add("occurredAtUtc is required.");
    if (request.Payload is null || request.Payload.Value.ValueKind != System.Text.Json.JsonValueKind.Object)
      errors.Add("payload must be an object.");
    return errors;
  }

  /// <summary>Validates a legal entity plus any number of route keys (item, batch or serial numbers).</summary>
  public static IReadOnlyList<string> ValidateRoute(string? legalEntity, params (string? Value, string Name)[] keys)
  {
    var errors = new List<string>();
    if (legalEntity is not null) LegalEntity(errors, legalEntity);
    foreach (var (value, name) in keys) Key(errors, value, name, required: true);
    return errors;
  }

  /// <summary>Correlation IDs and idempotency keys end up in logs and Dataverse alternate-key URLs, so only safe characters are allowed.</summary>
  public static string? ValidateOpaqueHeader(string? value, string name)
  {
    if (string.IsNullOrWhiteSpace(value)) return $"{name} is required.";
    return OpaqueHeaderRegex().IsMatch(value) ? null : $"{name} must be 1 to 100 letters, digits, '.', '_' or '-'.";
  }

  /// <summary>Item, batch and serial numbers are used in Dataverse alternate-key URLs, which reject characters such as / : ? % &amp;.</summary>
  private static void Key(List<string> errors, string? value, string name, bool required)
  {
    if (string.IsNullOrEmpty(value))
    {
      if (required) errors.Add($"{name} is required.");
      return;
    }
    if (!KeyRegex().IsMatch(value))
      errors.Add($"{name} must be 1 to 50 letters, digits, spaces, '.', '_' or '-'.");
  }

  private static void LegalEntity(List<string> errors, string? value)
  {
    if (string.IsNullOrWhiteSpace(value) || !LegalEntityRegex().IsMatch(value))
      errors.Add("legalEntity must contain 2 to 8 uppercase letters or digits.");
  }

  private static void Required(List<string> errors, string? value, string name, int maxLength, int minLength = 1)
  {
    var trimmed = value?.Trim();
    if (string.IsNullOrEmpty(trimmed) || trimmed.Length < minLength || value!.Length > maxLength)
      errors.Add($"{name} must contain between {minLength} and {maxLength} characters.");
  }

  private static void Optional(List<string> errors, string? value, string name, int maxLength)
  {
    if (value?.Length > maxLength) errors.Add($"{name} must be at most {maxLength} characters.");
  }

  private static bool IsEmail(string value)
  {
    try { return new MailAddress(value).Address == value; }
    catch (FormatException) { return false; }
  }

  [GeneratedRegex("^[A-Z0-9]{2,8}$", RegexOptions.CultureInvariant)]
  private static partial Regex LegalEntityRegex();

  [GeneratedRegex("^[A-Za-z0-9._-]{1,100}$", RegexOptions.CultureInvariant)]
  private static partial Regex OpaqueHeaderRegex();

  [GeneratedRegex("^[A-Za-z0-9][A-Za-z0-9 ._-]{0,49}$", RegexOptions.CultureInvariant)]
  private static partial Regex KeyRegex();

  [GeneratedRegex("^[A-Z]{2}$", RegexOptions.CultureInvariant)]
  private static partial Regex CountryCodeRegex();
}
