using System;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;

namespace Mcrh.Plugins;

internal sealed class PluginRuntime
{
  private PluginRuntime(IServiceProvider serviceProvider, string operation)
  {
    Context = (IPluginExecutionContext?)serviceProvider.GetService(typeof(IPluginExecutionContext))
        ?? throw new InvalidPluginExecutionException($"{operation} requires an IPluginExecutionContext.");
    Tracing = (ITracingService?)serviceProvider.GetService(typeof(ITracingService))
        ?? throw new InvalidPluginExecutionException($"{operation} requires an ITracingService.");
    var factory = (IOrganizationServiceFactory?)serviceProvider.GetService(typeof(IOrganizationServiceFactory))
        ?? throw new InvalidPluginExecutionException($"{operation} requires an IOrganizationServiceFactory.");
    Service = factory.CreateOrganizationService(Context.UserId);
    Operation = operation;
  }

  internal IPluginExecutionContext Context { get; }

  internal ITracingService Tracing { get; }

  internal IOrganizationService Service { get; }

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

  internal bool SkipRecursion()
  {
    if (Context.Depth <= 1)
    {
      return false;
    }

    Trace("skipped because pipeline depth is greater than one");
    return true;
  }

  internal void RequirePipeline(string message, int stage, int mode)
  {
    if (!string.Equals(Context.MessageName, message, StringComparison.OrdinalIgnoreCase) ||
        !string.Equals(Context.PrimaryEntityName, Tables.Complaint, StringComparison.OrdinalIgnoreCase) ||
        Context.Stage != stage || Context.Mode != mode)
    {
      throw new InvalidPluginExecutionException(
          $"{Operation} is registered for {message}/{Tables.Complaint}/stage {stage}/mode {mode}; " +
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

    Trace($"failed with {exception.GetType().Name}");
    var message = exception is DomainRuleException
        ? exception.Message
        : $"{Operation} failed. Use correlation {Context.CorrelationId:D} to locate the trace.";
    return new InvalidPluginExecutionException(message, exception);
  }
}

internal static class EntityValues
{
  internal static TEnum RequiredChoice<TEnum>(Entity primary, Entity? fallback, string column)
      where TEnum : struct
  {
    var option = Value<OptionSetValue>(primary, fallback, column)
        ?? throw new DomainRuleException($"{column} is required.");
    return (TEnum)Enum.ToObject(typeof(TEnum), option.Value);
  }

  internal static T? Value<T>(Entity primary, Entity? fallback, string column)
      where T : class
  {
    if (primary.Contains(column))
    {
      return primary.GetAttributeValue<T>(column);
    }

    return fallback?.GetAttributeValue<T>(column);
  }

  internal static T? NullableValue<T>(Entity primary, Entity? fallback, string column)
      where T : struct
  {
    if (primary.Contains(column))
    {
      return primary.GetAttributeValue<T?>(column);
    }

    return fallback?.GetAttributeValue<T?>(column);
  }

  internal static string? Text(Entity primary, Entity? fallback, string column)
  {
    return Value<string>(primary, fallback, column);
  }
}
