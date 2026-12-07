using System;
using System.Linq;
using System.Text.RegularExpressions;

namespace Mcrh.Domain;

public static class Normalization
{
  private static readonly Regex HorizontalWhitespace = new Regex(@"[\t ]+", RegexOptions.Compiled);

  public static string? OptionalText(string? value)
  {
    if (string.IsNullOrWhiteSpace(value))
    {
      return null;
    }

    var lines = value!.Replace("\r\n", "\n").Replace('\r', '\n')
        .Split('\n')
        .Select(line => HorizontalWhitespace.Replace(line.Trim(), " "));
    var normalized = string.Join("\n", lines).Trim();
    return normalized.Length == 0 ? null : normalized;
  }

  public static string RequiredText(string? value, string fieldName)
  {
    return OptionalText(value) ?? throw new DomainRuleException($"{fieldName} is required.");
  }

  public static string? Identifier(string? value)
  {
    var normalized = OptionalText(value);
    return normalized?.Replace("\n", " ").ToUpperInvariant();
  }

  public static string RequiredIdentifier(string? value, string fieldName)
  {
    return Identifier(value) ?? throw new DomainRuleException($"{fieldName} is required.");
  }

  public static string? Email(string? value)
  {
    var normalized = OptionalText(value);
    return normalized?.Replace("\n", string.Empty).ToLowerInvariant();
  }

  public static string? Correlation(string? value)
  {
    var normalized = OptionalText(value);
    return normalized?.Replace("\n", string.Empty);
  }
}

public sealed class DomainRuleException : Exception
{
  public DomainRuleException(string message)
      : base(message)
  {
  }
}
