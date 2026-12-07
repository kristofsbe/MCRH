using System;
using System.Security.Cryptography;
using System.Text;

namespace Mcrh.Domain;

public static class ComplaintReference
{
  /// <summary>
  /// Builds <c>QC-yyyyMMdd-XXXXXXXX</c>, where the suffix is the first eight hex digits of
  /// <paramref name="uniqueId"/>. Pass a value that is unique per complaint (the record ID or a
  /// new GUID); the reference is the table's alternate key.
  /// </summary>
  public static string Generate(DateTime createdAtUtc, Guid uniqueId)
  {
    if (uniqueId == Guid.Empty)
    {
      throw new DomainRuleException("A non-empty unique identifier is required to generate a complaint reference.");
    }

    return $"QC-{ComplaintRules.Utc(createdAtUtc):yyyyMMdd}-{uniqueId:N}".Substring(0, 20).ToUpperInvariant();
  }
}

public static class Correlation
{
  public static string Resolve(string? supplied, Guid pipelineCorrelationId)
  {
    var normalized = Normalization.Correlation(supplied);
    if (normalized != null)
    {
      return normalized;
    }

    if (pipelineCorrelationId == Guid.Empty)
    {
      throw new DomainRuleException("A correlation identifier is required.");
    }

    return pipelineCorrelationId.ToString("D");
  }
}

public static class Idempotency
{
  public const string IntegrationRequestKeyPrefix = "mcrh-enrich-product-batch-";

  /// <summary>
  /// Key for the integration request (outbox row) that enriches a complaint. The same inputs
  /// always give the same key, so a retried plug-in run finds the row it already wrote.
  /// <paramref name="changeId"/> identifies the change that asked for enrichment: empty for the
  /// complaint's creation, the async operation ID for a later identifier change. A later change
  /// therefore gets a new key even when it restores earlier values. The key only uses letters,
  /// digits and dashes, so it is safe in Dataverse alternate-key URLs.
  /// </summary>
  public static string IntegrationRequestKey(Guid complaintId, string legalEntity, string itemNumber, string? batchNumber, string? serialNumber, Guid changeId = default)
  {
    if (complaintId == Guid.Empty)
    {
      throw new DomainRuleException("A complaint identifier is required for integration idempotency.");
    }

    var material = string.Join("|", new[]
    {
            complaintId.ToString("N"),
            Normalization.RequiredIdentifier(legalEntity, nameof(legalEntity)),
            Normalization.RequiredIdentifier(itemNumber, nameof(itemNumber)),
            Normalization.Identifier(batchNumber) ?? string.Empty,
            Normalization.Identifier(serialNumber) ?? string.Empty,
            changeId == Guid.Empty ? string.Empty : changeId.ToString("N"),
        });

    using var sha256 = SHA256.Create();
    var hash = sha256.ComputeHash(Encoding.UTF8.GetBytes(material));
    var builder = new StringBuilder(hash.Length * 2);
    foreach (var value in hash)
    {
      builder.Append(value.ToString("x2"));
    }

    return IntegrationRequestKeyPrefix + builder;
  }
}
