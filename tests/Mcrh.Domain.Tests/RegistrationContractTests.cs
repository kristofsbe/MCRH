using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using Mcrh.Plugins;
using Microsoft.Xrm.Sdk;
using Xunit;

namespace Mcrh.Domain.Tests;

/// <summary>
/// Checks the step and Custom API registrations in solution/MCRHCore against the plug-ins, so a
/// change on one side that is not made on the other fails here instead of in Dataverse.
/// </summary>
public sealed class RegistrationContractTests
{
  private const string PreImage = "PreImage";
  private const string PostImage = "PostImage";

  private static readonly string[] Identifiers = { "mcrh_batchnumber", "mcrh_itemnumber", "mcrh_legalentity", "mcrh_serialnumber" };

  private static readonly string[] PublishPostImage =
      Identifiers.Concat(new[] { "mcrh_name", "mcrh_correlationid", "mcrh_integrationstate" }).ToArray();

  // What each plug-in needs: the columns it reads from each image and the columns that must trigger it.
  private static readonly StepContract[] Expected =
  {
    new StepContract("ValidateComplaintTransition", "Update", 10, 0, new[] { "mcrh_lifecycle" },
        new ImageContract(PreImage, 0, "mcrh_customerimpact", "mcrh_lifecycle", "mcrh_perceivedseverity")),
    new StepContract("EnrichComplaintCreate", "Create", 20, 0, Array.Empty<string>()),
    new StepContract("EnrichComplaintUpdate", "Update", 20, 0,
        new[]
        {
          "mcrh_batchnumber", "mcrh_calculatedrisk", "mcrh_company", "mcrh_customerimpact", "mcrh_description", "mcrh_itemnumber", "mcrh_legalentity",
          "mcrh_perceivedseverity", "mcrh_reporteremail", "mcrh_reportername", "mcrh_rootcausecategory", "mcrh_rootcausesummary",
          "mcrh_serialnumber",
        },
        new ImageContract(PreImage, 0, "mcrh_batchnumber", "mcrh_calculatedrisk", "mcrh_customerimpact",
            "mcrh_itemnumber", "mcrh_legalentity", "mcrh_perceivedseverity")),
    new StepContract("InitializeInvestigation", "Create", 40, 0, Array.Empty<string>(),
        new ImageContract(PostImage, 1, "mcrh_calculatedrisk", "mcrh_correlationid", "mcrh_name", "mcrh_responsedueatutc", "ownerid")),
    new StepContract("PublishComplaintIntegrationRequest", "Create", 40, 1, Array.Empty<string>(),
        new ImageContract(PostImage, 1, PublishPostImage)),
    new StepContract("PublishComplaintIntegrationRequest", "Update", 40, 1, Identifiers,
        new ImageContract(PreImage, 0, Identifiers),
        new ImageContract(PostImage, 1, PublishPostImage)),
  };

  private static readonly Dictionary<string, Guid> MessageIds = new Dictionary<string, Guid>
  {
    ["Create"] = Guid.Parse("9ebdbb1b-ea3e-db11-86a7-000a3a5473e8"),
    ["Update"] = Guid.Parse("20bebb1b-ea3e-db11-86a7-000a3a5473e8"),
  };

  [Fact]
  public void Step_registrations_match_what_the_plugins_need()
  {
    var registered = LoadSteps().ToArray();

    Assert.Equal(
        Expected.Select(item => item.Key).OrderBy(key => key),
        registered.Select(item => item.Key).OrderBy(key => key));
    foreach (var expected in Expected)
    {
      var actual = registered.Single(item => item.Key == expected.Key);
      Assert.Equal((expected.Key, expected.Stage, expected.Mode), (actual.Key, actual.Stage, actual.Mode));
      Assert.Equal(expected.Filtering.OrderBy(name => name), actual.Filtering.OrderBy(name => name));
      Assert.Equal(
          expected.Images.Select(image => image.Describe()).OrderBy(text => text),
          actual.Images.Select(image => image.Describe()).OrderBy(text => text));
      Assert.All(actual.Images, image => Assert.Equal(expected.Message == "Create" ? "id" : "Target", image.MessageProperty));
    }
  }

  [Fact]
  public void Each_registered_step_passes_the_plugins_own_pipeline_check()
  {
    foreach (var step in LoadSteps())
    {
      var plugin = (IPlugin)Activator.CreateInstance(typeof(EnrichComplaintCreate).Assembly.GetType("Mcrh.Plugins." + step.Plugin, true)!)!;
      var harness = new PluginHarness(new FakeOrganizationService(), step.Message, step.Stage, step.Mode);

      // No target or images are supplied, so the plug-in fails, but only after accepting the pipeline.
      var exception = Assert.Throws<InvalidPluginExecutionException>(() => plugin.Execute(harness.Provider));
      Assert.DoesNotContain("is registered for", exception.Message, StringComparison.Ordinal);
    }
  }

  [Fact]
  public void Custom_api_response_properties_match_the_plugin_outputs()
  {
    var folder = Path.Combine(SolutionFolder(), "customapis", "mcrh_EvaluateComplaintClosure");
    var api = XDocument.Load(Path.Combine(folder, "customapi.xml")).Root!;
    Assert.Equal("1", api.Element("bindingtype")!.Value);
    Assert.Equal("mcrh_qualitycomplaint", api.Element("boundentitylogicalname")!.Value);
    var properties = Directory.GetFiles(Path.Combine(folder, "customapiresponseproperties"), "customapiresponseproperty.xml", SearchOption.AllDirectories)
        .Select(file => XDocument.Load(file).Root!)
        .ToDictionary(item => item.Attribute("uniquename")!.Value, item => int.Parse(item.Element("type")!.Value));

    var service = PluginAdapterTests.ClosureService("Synthetic root cause.");
    var complaint = service.Entities.Single(item => item.LogicalName == "mcrh_qualitycomplaint");
    var harness = new PluginHarness(service, api.Attribute("uniquename")!.Value, 30, 0, primaryEntityId: complaint.Id);
    new EvaluateComplaintClosure().Execute(harness.Provider);

    Assert.Equal(properties.Keys.OrderBy(key => key), harness.OutputParameters.Keys.OrderBy(key => key));
    foreach (var output in harness.OutputParameters)
    {
      // Custom API type codes: 0 Boolean, 1 DateTime, 7 Integer, 10 String.
      var expectedType = output.Value switch { bool _ => 0, DateTime _ => 1, int _ => 7, string _ => 10, _ => -1 };
      Assert.True(expectedType == properties[output.Key], $"{output.Key} is registered as type {properties[output.Key]}.");
    }
  }

  private static IEnumerable<RegisteredStep> LoadSteps()
  {
    foreach (var file in Directory.GetFiles(Path.Combine(SolutionFolder(), "SdkMessageProcessingSteps"), "*.xml"))
    {
      var step = XDocument.Load(file).Root!;
      var name = step.Attribute("Name")!.Value;
      Assert.StartsWith("Mcrh.Plugins.", name, StringComparison.Ordinal);
      Assert.Equal("mcrh_qualitycomplaint", step.Element("PrimaryEntity")!.Value);
      var messageId = Guid.Parse(step.Element("SdkMessageId")!.Value);
      yield return new RegisteredStep(
          name.Substring("Mcrh.Plugins.".Length, name.IndexOf(':') - "Mcrh.Plugins.".Length),
          MessageIds.Single(item => item.Value == messageId).Key,
          int.Parse(step.Element("Stage")!.Value),
          int.Parse(step.Element("Mode")!.Value),
          Split(step.Element("FilteringAttributes")!.Value),
          step.Descendants("SdkMessageProcessingStepImage").Select(image => new ImageContract(
              image.Element("EntityAlias")!.Value,
              int.Parse(image.Element("ImageType")!.Value),
              Split(image.Element("Attributes")!.Value))
          {
            MessageProperty = image.Element("MessagePropertyName")!.Value,
          }).ToArray());
    }
  }

  private static string[] Split(string value) =>
      value.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries).Select(item => item.Trim()).ToArray();

  private static string SolutionFolder()
  {
    for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory != null; directory = directory.Parent)
    {
      var candidate = Path.Combine(directory.FullName, "solution", "MCRHCore");
      if (Directory.Exists(candidate))
      {
        return candidate;
      }
    }

    throw new DirectoryNotFoundException("solution/MCRHCore was not found above the test output folder.");
  }

  private sealed class StepContract
  {
    internal StepContract(string plugin, string message, int stage, int mode, string[] filtering, params ImageContract[] images)
    {
      Key = plugin + "/" + message;
      Message = message;
      Stage = stage;
      Mode = mode;
      Filtering = filtering;
      Images = images;
    }

    internal string Key { get; }

    internal string Message { get; }

    internal int Stage { get; }

    internal int Mode { get; }

    internal string[] Filtering { get; }

    internal ImageContract[] Images { get; }
  }

  private sealed class RegisteredStep
  {
    internal RegisteredStep(string plugin, string message, int stage, int mode, string[] filtering, ImageContract[] images)
    {
      Plugin = plugin;
      Message = message;
      Key = plugin + "/" + message;
      Stage = stage;
      Mode = mode;
      Filtering = filtering;
      Images = images;
    }

    internal string Plugin { get; }

    internal string Message { get; }

    internal string Key { get; }

    internal int Stage { get; }

    internal int Mode { get; }

    internal string[] Filtering { get; }

    internal ImageContract[] Images { get; }
  }

  private sealed class ImageContract
  {
    internal ImageContract(string alias, int type, params string[] columns)
    {
      Alias = alias;
      Type = type;
      Columns = columns;
    }

    internal string Alias { get; }

    internal int Type { get; }

    internal string[] Columns { get; }

    internal string MessageProperty { get; init; } = string.Empty;

    internal string Describe() => $"{Alias} (type {Type}): {string.Join(",", Columns.OrderBy(name => name, StringComparer.Ordinal))}";
  }
}
