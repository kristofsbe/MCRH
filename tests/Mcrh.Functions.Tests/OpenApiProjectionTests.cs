using System.Reflection;
using System.Text.Json;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;

namespace Mcrh.Functions.Tests;

public sealed class OpenApiProjectionTests
{
  public static TheoryData<Type, string> DtoSchemas => new()
    {
        { typeof(PublicComplaintRequest), "PublicComplaintRequest" },
        { typeof(PublicComplaintAccepted), "PublicComplaintAccepted" },
        { typeof(ProductSnapshot), "ProductSnapshot" },
        { typeof(BatchSnapshot), "BatchSnapshot" },
        { typeof(TraceabilityNode), "TraceabilityNode" },
        { typeof(TraceabilityEdge), "TraceabilityEdge" },
        { typeof(TraceabilityResponse), "TraceabilityResponse" },
        { typeof(QualityInvestigationCommand), "QualityInvestigationCommand" },
        { typeof(ReplacementOrderCommand), "ReplacementOrderCommand" },
        { typeof(CommandAccepted), "CommandAccepted" },
        { typeof(SimulatedEventRequest), "SimulatedEventRequest" },
        { typeof(EventAccepted), "EventAccepted" },
        { typeof(ProblemDetails), "ProblemDetails" },
        { typeof(ComplaintIntegrationStatus), "ComplaintIntegrationStatus" },
    };

  [Theory]
  [MemberData(nameof(DtoSchemas))]
  public void Dto_property_names_are_an_exact_projection_of_openapi(Type dtoType, string schemaName)
  {
    using var openApi = LoadOpenApi();
    var schema = openApi.RootElement
        .GetProperty("components")
        .GetProperty("schemas")
        .GetProperty(schemaName);
    var contractNames = schema.GetProperty("properties")
        .EnumerateObject()
        .Select(property => property.Name)
        .Order(StringComparer.Ordinal)
        .ToArray();
    var dtoNames = dtoType.GetProperties(BindingFlags.Instance | BindingFlags.Public)
        .Select(property => McrhJson.Options.PropertyNamingPolicy!.ConvertName(property.Name))
        .Order(StringComparer.Ordinal)
        .ToArray();

    Assert.Equal(contractNames, dtoNames);
  }

  [Fact]
  public void Simulation_modes_are_an_exact_projection_of_openapi()
  {
    using var openApi = LoadOpenApi();
    var contractValues = openApi.RootElement
        .GetProperty("components")
        .GetProperty("schemas")
        .GetProperty("SimulationMode")
        .GetProperty("enum")
        .EnumerateArray()
        .Select(value => value.GetString())
        .ToArray();
    string[] implementationValues =
    [
        "success",
            "not-found",
            "throttled",
            "delayed",
            "transient-failure",
            "permanent-failure",
            "duplicate",
        ];

    Assert.Equal(contractValues, implementationValues);
    Assert.Equal(implementationValues.Length, Enum.GetValues<SimulationMode>().Length);
  }

  [Fact]
  public void Openapi_keeps_anonymous_intake_and_protected_internal_operations()
  {
    using var openApi = LoadOpenApi();
    var root = openApi.RootElement;
    var intake = root.GetProperty("paths").GetProperty("/api/intake/complaints").GetProperty("post");

    Assert.Empty(intake.GetProperty("security").EnumerateArray());
    Assert.Equal("functionKey", root.GetProperty("security")[0].EnumerateObject().Single().Name);
    Assert.Equal("x-functions-key", root.GetProperty("components").GetProperty("securitySchemes").GetProperty("functionKey").GetProperty("name").GetString());
  }

  [Fact]
  public void Every_operation_requires_correlation_and_every_post_requires_idempotency()
  {
    using var openApi = LoadOpenApi();

    foreach (var path in openApi.RootElement.GetProperty("paths").EnumerateObject())
    {
      foreach (var operation in path.Value.EnumerateObject())
      {
        var references = operation.Value.GetProperty("parameters")
            .EnumerateArray()
            .Select(parameter => parameter.GetProperty("$ref").GetString())
            .ToArray();
        Assert.Contains("#/components/parameters/CorrelationId", references);
        if (operation.NameEquals("post"))
          Assert.Contains("#/components/parameters/IdempotencyKey", references);
      }
    }
  }

  private static JsonDocument LoadOpenApi()
  {
    var directory = new DirectoryInfo(AppContext.BaseDirectory);
    while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "Mcrh.sln")))
      directory = directory.Parent;

    Assert.NotNull(directory);
    var path = Path.Combine(directory!.FullName, "integration", "openapi.json");
    return JsonDocument.Parse(File.ReadAllText(path));
  }
}
