using System;
using System.Linq;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;

namespace Mcrh.Plugins;

internal sealed class PluginRuntime
{
  private readonly IOrganizationServiceFactory factory;
  private IOrganizationService? service;
  private IOrganizationService? systemService;

  private PluginRuntime(IServiceProvider serviceProvider, string operation)
  {
    Context = (IPluginExecutionContext?)serviceProvider.GetService(typeof(IPluginExecutionContext))
        ?? throw new InvalidPluginExecutionException($"{operation} requires an IPluginExecutionContext.");
    Tracing = (ITracingService?)serviceProvider.GetService(typeof(ITracingService))
        ?? throw new InvalidPluginExecutionException($"{operation} requires an ITracingService.");
    factory = (IOrganizationServiceFactory?)serviceProvider.GetService(typeof(IOrganizationServiceFactory))
        ?? throw new InvalidPluginExecutionException($"{operation} requires an IOrganizationServiceFactory.");
    Operation = operation;
  }

  internal IPluginExecutionContext Context { get; }

  internal ITracingService Tracing { get; }

  /// <summary>Runs as the calling user, so the user's own privileges apply.</summary>
  internal IOrganizationService Service => service ??= factory.CreateOrganizationService(Context.UserId);

  /// <summary>
  /// Runs as SYSTEM. Used for rows the platform maintains on the user's behalf (investigation and
  /// tasks, outbox rows, the closure cache) and for closure facts, which must not depend on what
  /// the caller can see.
  /// </summary>
  internal IOrganizationService SystemService => systemService ??= factory.CreateOrganizationService(null);

  internal string Operation { get; }

  internal static PluginRuntime Create(IServiceProvider provider, string operation)
  {
    if (provider == null)
    {
      throw new ArgumentNullException(nameof(provider));
    }

    var runtime = new PluginRuntime(provider, operation);
    runtime.Trace("start");
    return runtime;
  }

  internal void RequirePipeline(int stage, int mode, params string[] messages)
  {
    if (!messages.Any(message => string.Equals(Context.MessageName, message, StringComparison.OrdinalIgnoreCase)) ||
        !string.Equals(Context.PrimaryEntityName, Tables.Complaint, StringComparison.OrdinalIgnoreCase) ||
        Context.Stage != stage || Context.Mode != mode)
    {
      throw new InvalidPluginExecutionException(
          $"{Operation} is registered for {string.Join("|", messages)}/{Tables.Complaint}/stage {stage}/mode {mode}; " +
          $"received {Context.MessageName}/{Context.PrimaryEntityName}/stage {Context.Stage}/mode {Context.Mode}.");
    }
  }

  internal Entity TargetEntity()
  {
    if (!Context.InputParameters.Contains("Target") || Context.InputParameters["Target"] is not Entity target)
    {
      throw new InvalidPluginExecutionException($"{Operation} requires an Entity Target input.");
    }

    return target;
  }

  internal Entity Image(string alias, bool postImage)
  {
    var images = postImage ? Context.PostEntityImages : Context.PreEntityImages;
    if (!images.Contains(alias))
    {
      throw new InvalidPluginExecutionException($"{Operation} requires the {alias} image from the registration contract.");
    }

    return images[alias];
  }

  internal Guid ComplaintId(Entity fallback)
  {
    var id = Context.PrimaryEntityId != Guid.Empty ? Context.PrimaryEntityId : fallback.Id;
    return id != Guid.Empty ? id : throw new InvalidPluginExecutionException($"{Operation} requires the complaint identifier.");
  }

  internal void Trace(string message)
  {
    Tracing.Trace(
        "MCRH {0}; correlation={1}; operation={2}; depth={3}; {4}",
        Operation,
        Context.CorrelationId,
        Context.OperationId,
        Context.Depth,
        message);
  }

  internal InvalidPluginExecutionException Failure(Exception exception)
  {
    if (exception is InvalidPluginExecutionException pluginException)
    {
      return pluginException;
    }

    if (exception is DomainRuleException)
    {
      Trace($"rule failed: {exception.Message}");
      return new InvalidPluginExecutionException(exception.Message, exception);
    }

    Trace($"failed: {exception}");
    return new InvalidPluginExecutionException(
        $"{Operation} failed. Use correlation {Context.CorrelationId:D} to locate the trace.", exception);
  }
}

internal static class EntityValues
{
  /// <summary>Reads a column from <paramref name="primary"/>, or from <paramref name="fallback"/> when the primary entity does not contain it.</summary>
  internal static T? Value<T>(Entity primary, Entity? fallback, string column)
      where T : class
  {
    if (primary.Contains(column))
    {
      return primary.GetAttributeValue<T>(column);
    }

    return fallback?.GetAttributeValue<T>(column);
  }

  internal static TEnum RequiredChoice<TEnum>(Entity primary, Entity? fallback, string column)
      where TEnum : struct
  {
    var option = Value<OptionSetValue>(primary, fallback, column)
        ?? throw new DomainRuleException($"{column} is required.");
    return (TEnum)Enum.ToObject(typeof(TEnum), option.Value);
  }
}
