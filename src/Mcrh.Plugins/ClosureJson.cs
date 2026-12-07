using System.Collections.Generic;
using System.Linq;
using System.Text;
using Mcrh.Domain;

namespace Mcrh.Plugins;

internal static class ClosureJson
{
  internal static string Serialize(IEnumerable<ClosureCondition> conditions)
  {
    return "[" + string.Join(",", conditions.Select(condition =>
        $"{{\"code\":\"{Escape(condition.Code)}\",\"message\":\"{Escape(condition.Message)}\"}}")) + "]";
  }

  private static string Escape(string value)
  {
    var builder = new StringBuilder(value.Length + 8);
    foreach (var character in value)
    {
      switch (character)
      {
        case '\\':
          builder.Append("\\\\");
          break;
        case '"':
          builder.Append("\\\"");
          break;
        case '\n':
          builder.Append("\\n");
          break;
        case '\r':
          builder.Append("\\r");
          break;
        case '\t':
          builder.Append("\\t");
          break;
        default:
          if (character < 0x20)
          {
            builder.Append("\\u").Append(((int)character).ToString("x4"));
          }
          else
          {
            builder.Append(character);
          }

          break;
      }
    }

    return builder.ToString();
  }
}
