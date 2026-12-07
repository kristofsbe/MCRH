using Mcrh.Domain;
using Microsoft.Xrm.Sdk;

namespace Mcrh.Plugins;

/// <summary>
/// Normalizes the complaint's free-text and identifier columns that are present on the target.
/// Create and Update use the same list, and the Update step's filtering attributes include it.
/// </summary>
internal static class ComplaintNormalizer
{
  internal static readonly string[] TextColumns =
  {
    Columns.ReporterName,
    Columns.Company,
    Columns.Description,
    Columns.CustomerImpact,
    Columns.RootCauseCategory,
    Columns.RootCauseSummary,
  };

  internal static readonly string[] IdentifierColumns =
  {
    Columns.LegalEntity,
    Columns.ItemNumber,
    Columns.SerialNumber,
    Columns.BatchNumber,
  };

  internal static void Normalize(Entity target)
  {
    foreach (var column in TextColumns)
    {
      Apply(target, column, Normalization.OptionalText);
    }

    foreach (var column in IdentifierColumns)
    {
      Apply(target, column, Normalization.Identifier);
    }

    Apply(target, Columns.ReporterEmail, Normalization.Email);
  }

  /// <summary>Legal entity and item number identify the product for enrichment; they cannot be empty.</summary>
  internal static void RequireProductIdentifiers(Entity target, bool onlyWhenPresent)
  {
    Require(target, Columns.LegalEntity, "Legal entity", onlyWhenPresent);
    Require(target, Columns.ItemNumber, "Item number", onlyWhenPresent);
  }

  private static void Require(Entity target, string column, string label, bool onlyWhenPresent)
  {
    if (onlyWhenPresent && !target.Contains(column))
    {
      return;
    }

    if (target.GetAttributeValue<string>(column) == null)
    {
      throw new DomainRuleException($"{label} is required.");
    }
  }

  private static void Apply(Entity target, string column, System.Func<string?, string?> normalize)
  {
    if (target.Contains(column))
    {
      target[column] = normalize(target.GetAttributeValue<string>(column));
    }
  }
}
