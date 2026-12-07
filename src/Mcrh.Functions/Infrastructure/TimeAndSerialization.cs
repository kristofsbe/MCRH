using System.Text.Json;
using System.Text.Json.Serialization;

namespace Mcrh.Functions.Infrastructure;

public interface IClock
{
  DateTimeOffset UtcNow { get; }
}
public sealed class SystemClock : IClock
{
  public DateTimeOffset UtcNow => DateTimeOffset.UtcNow;
}

public static class McrhJson
{
  public static JsonSerializerOptions Options { get; } = CreateOptions();

  private static JsonSerializerOptions CreateOptions()
  {
    var options = new JsonSerializerOptions(JsonSerializerDefaults.Web)
    {
      DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
      UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
      PropertyNameCaseInsensitive = true,
    };
    options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase, allowIntegerValues: false));
    return options;
  }
}
