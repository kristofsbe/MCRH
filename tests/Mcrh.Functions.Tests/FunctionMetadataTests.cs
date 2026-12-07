using System.Reflection;
using Mcrh.Functions.Functions;
using Microsoft.Azure.Functions.Worker;

namespace Mcrh.Functions.Tests;

public sealed class FunctionMetadataTests
{
  public static TheoryData<string, string, string, AuthorizationLevel> HttpOperations => new()
    {
        { "submitComplaint", "post", "intake/complaints", AuthorizationLevel.Anonymous },
        { "getFnoProduct", "get", "fno/{legalEntity}/products/{itemNumber}", AuthorizationLevel.Function },
        { "getFnoBatch", "get", "fno/{legalEntity}/products/{itemNumber}/batches/{batchNumber}", AuthorizationLevel.Function },
        { "getFnoSerialTraceability", "get", "fno/{legalEntity}/serials/{serialNumber}/traceability", AuthorizationLevel.Function },
        { "createFnoQualityInvestigation", "post", "fno/{legalEntity}/quality-investigations", AuthorizationLevel.Function },
        { "createFnoReplacementOrder", "post", "fno/{legalEntity}/replacement-orders", AuthorizationLevel.Function },
        { "simulateFnoEvent", "post", "fno/events/simulate", AuthorizationLevel.Function },
    };

  [Theory]
  [MemberData(nameof(HttpOperations))]
  public void Http_function_metadata_matches_frozen_openapi(
      string operationId,
      string method,
      string route,
      AuthorizationLevel authorizationLevel)
  {
    var function = PublicFunctions().Single(entry => entry.Attribute.Name == operationId);
    var trigger = function.Method.GetParameters()
        .Select(parameter => parameter.GetCustomAttribute<HttpTriggerAttribute>())
        .Single(attribute => attribute is not null)!;

    Assert.Equal(route, trigger.Route);
    Assert.Equal(authorizationLevel, trigger.AuthLevel);
    var methods = trigger.Methods ?? throw new Xunit.Sdk.XunitException("HTTP trigger methods were not configured.");
    Assert.Single(methods);
    Assert.Equal(method, methods.Single(), ignoreCase: true);
  }

  [Fact]
  public void Http_provider_exposes_exactly_the_seven_frozen_operations()
  {
    var operationIds = PublicFunctions()
        .Select(entry => entry.Attribute.Name)
        .Order(StringComparer.Ordinal)
        .ToArray();
    var expected = HttpOperations
        .Select(row => Assert.IsType<string>(row[0]))
        .Order(StringComparer.Ordinal)
        .ToArray();

    Assert.Equal(expected, operationIds);
  }

  [Fact]
  public void Queue_worker_uses_canonical_queue_and_storage_connection()
  {
    var method = typeof(BackgroundFunctions).GetMethod(nameof(BackgroundFunctions.ProcessIntegrationRequestAsync));
    Assert.NotNull(method);
    Assert.Equal("processIntegrationRequest", method!.GetCustomAttribute<FunctionAttribute>()!.Name);
    var triggerData = method.GetParameters()[0].CustomAttributes
        .Single(attribute => attribute.AttributeType.Name == "QueueTriggerAttribute");

    Assert.Equal("mcrh-integration-requests", Assert.IsType<string>(triggerData.ConstructorArguments.Single().Value));
    var connection = triggerData.NamedArguments.Single(argument => argument.MemberName == "Connection");
    Assert.Equal("AzureWebJobsStorage", Assert.IsType<string>(connection.TypedValue.Value));
  }

  [Fact]
  public void Reconciliation_timer_runs_every_five_minutes_and_not_on_startup()
  {
    var method = typeof(BackgroundFunctions).GetMethod(nameof(BackgroundFunctions.ReconcileIntegrationRequestsAsync));
    Assert.NotNull(method);
    Assert.Equal("reconcileIntegrationRequests", method!.GetCustomAttribute<FunctionAttribute>()!.Name);
    var trigger = method.GetParameters()[0].GetCustomAttribute<TimerTriggerAttribute>();

    Assert.NotNull(trigger);
    Assert.Equal("0 */5 * * * *", trigger!.Schedule);
    Assert.False(trigger.RunOnStartup);
  }

  private static IReadOnlyList<(MethodInfo Method, FunctionAttribute Attribute)> PublicFunctions() =>
      typeof(HttpApiFunctions)
          .GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly)
          .Select(method => (Method: method, Attribute: method.GetCustomAttribute<FunctionAttribute>()))
          .Where(entry => entry.Attribute is not null)
          .Select(entry => (entry.Method, entry.Attribute!))
          .ToArray();
}
