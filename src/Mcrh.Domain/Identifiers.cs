using System;
using System.Security.Cryptography;
using System.Text;

namespace Mcrh.Domain;

public static class ComplaintReference
{
  public static string Generate(DateTime createdAtUtc, Guid operationId)
  {
    if (operationId == Guid.Empty)
    {
      throw new DomainRuleException("A non-empty operation identifier is required to generate a complaint reference.");
    }

    return $"QC-{ComplaintRules.Utc(createdAtUtc):yyyyMMdd}-{operationId:N}".Substring(0, 20).ToUpperInvariant();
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
  public static string IntegrationRequestKey(Guid complaintId, string legalEntity, string itemNumber, string? batchNumber, string? serialNumber)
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
        });

    using var sha256 = SHA256.Create();
    var hash = sha256.ComputeHash(Encoding.UTF8.GetBytes(material));
    var builder = new StringBuilder(hash.Length * 2);
    foreach (var value in hash)
    {
      builder.Append(value.ToString("x2"));
    }

    return "mcrh:enrich-product-batch:" + builder;
  }
}
