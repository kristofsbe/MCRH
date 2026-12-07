using System;

namespace Mcrh.Domain;

/// <summary>A business rule was broken. The message is safe to show to the user.</summary>
public sealed class DomainRuleException : Exception
{
  public DomainRuleException(string message)
      : base(message)
  {
  }
}
