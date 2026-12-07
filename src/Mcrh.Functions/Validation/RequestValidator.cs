using System.Net.Mail;
using System.Text.RegularExpressions;
using Mcrh.Functions.Contracts;

namespace Mcrh.Functions.Validation;

public static partial class RequestValidator
{
  public static IReadOnlyList<string> Validate(PublicComplaintRequest request)
  {
    var errors = new List<string>();
    Required(errors, request.ReporterName, "reporterName", 120);
    if (string.IsNullOrWhiteSpace(request.ReporterEmail) || request.ReporterEmail.Length > 254 || !IsEmail(request.ReporterEmail))
      errors.Add("reporterEmail must be a valid email address of at most 254 characters.");
    Optional(errors, request.Company, "company", 160);
    LegalEntity(errors, request.LegalEntity);
    Required(errors, request.ItemNumber, "itemNumber", 50);
    Optional(errors, request.SerialNumber, "serialNumber", 50);
    Optional(errors, request.BatchNumber, "batchNumber", 50);
    Required(errors, request.Description, "description", 4000, 10);
    if (request.PerceivedSeverity is null) errors.Add("perceivedSeverity is required.");
    Optional(errors, request.CustomerImpact, "customerImpact", 2000);
    if (request.ConsentAccepted is not true) errors.Add("consentAccepted must be true.");
    Required(errors, request.SourcePage, "sourcePage", 200);
    return errors;
  }

  public static IReadOnlyList<string> Validate(QualityInvestigationCommand request)
  {
    var errors = new List<string>();
    Required(errors, request.ComplaintReference, "complaintReference", 200);
    Required(errors, request.ItemNumber, "itemNumber", 50);
    Optional(errors, request.BatchNumber, "batchNumber", 50);
    Optional(errors, request.SerialNumber, "serialNumber", 50);
    Required(errors, request.Reason, "reason", 2000);
    if (request.RequestedAtUtc is null) errors.Add("requestedAtUtc is required.");
    return errors;
  }

  public static IReadOnlyList<string> Validate(ReplacementOrderCommand request)
  {
    var errors = new List<string>();
    Required(errors, request.ComplaintReference, "complaintReference", 200);
    Required(errors, request.ItemNumber, "itemNumber", 50);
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

  public static IReadOnlyList<string> ValidateLegalEntityAndKey(string? legalEntity, string? key, string keyName)
  {
    var errors = new List<string>();
    LegalEntity(errors, legalEntity);
    Required(errors, key, keyName, 50);
    return errors;
  }

  public static string? ValidateOpaqueHeader(string? value, string name)
  {
    if (string.IsNullOrWhiteSpace(value)) return $"{name} is required.";
    return value.Length > 100 ? $"{name} must be at most 100 characters." : null;
  }

  private static void LegalEntity(List<string> errors, string? value)
  {
    if (string.IsNullOrWhiteSpace(value) || !LegalEntityRegex().IsMatch(value))
      errors.Add("legalEntity must contain 2 to 8 uppercase letters or digits.");
  }

  private static void Required(List<string> errors, string? value, string name, int maxLength, int minLength = 1)
  {
    if (string.IsNullOrWhiteSpace(value) || value.Length < minLength || value.Length > maxLength)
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

  [GeneratedRegex("^[A-Z]{2}$", RegexOptions.CultureInvariant)]
  private static partial Regex CountryCodeRegex();
}
