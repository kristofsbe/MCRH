using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;
using Moq;

namespace Mcrh.Domain.Tests;

internal sealed class PluginHarness
{
  internal static readonly Guid AsyncOperationId = Guid.Parse("11111111-2222-3333-4444-555555555555");

  internal PluginHarness(
      FakeOrganizationService service,
      string message,
      int stage,
      int mode,
      Entity? target = null,
      Entity? preImage = null,
      Entity? postImage = null,
      int depth = 1,
      Guid? primaryEntityId = null,
      Guid? operationId = null)
  {
    Service = service;
    InputParameters = new ParameterCollection();
    OutputParameters = new ParameterCollection();
    PreImages = new EntityImageCollection();
    PostImages = new EntityImageCollection();
    if (target != null)
    {
      InputParameters["Target"] = target;
    }

    if (preImage != null)
    {
      PreImages["PreImage"] = preImage;
    }

    if (postImage != null)
    {
      PostImages["PostImage"] = postImage;
    }

    CorrelationId = Guid.Parse("aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb");
    // Dataverse only sets an operation ID for asynchronous steps.
    OperationId = operationId ?? (mode == 1 ? AsyncOperationId : Guid.Empty);
    OperationCreatedOn = new DateTime(2026, 7, 13, 12, 0, 0, DateTimeKind.Utc);
    var context = new Mock<IPluginExecutionContext>();
    context.SetupGet(item => item.MessageName).Returns(message);
    context.SetupGet(item => item.PrimaryEntityName).Returns("mcrh_qualitycomplaint");
    context.SetupGet(item => item.PrimaryEntityId).Returns(primaryEntityId ?? target?.Id ?? postImage?.Id ?? Guid.Empty);
    context.SetupGet(item => item.Stage).Returns(stage);
    context.SetupGet(item => item.Mode).Returns(mode);
    context.SetupGet(item => item.Depth).Returns(depth);
    context.SetupGet(item => item.CorrelationId).Returns(CorrelationId);
    context.SetupGet(item => item.OperationId).Returns(OperationId);
    context.SetupGet(item => item.OperationCreatedOn).Returns(OperationCreatedOn);
    context.SetupGet(item => item.UserId).Returns(Guid.Parse("eeeeeeee-1111-2222-3333-ffffffffffff"));
    context.SetupGet(item => item.InputParameters).Returns(InputParameters);
    context.SetupGet(item => item.OutputParameters).Returns(OutputParameters);
    context.SetupGet(item => item.PreEntityImages).Returns(PreImages);
    context.SetupGet(item => item.PostEntityImages).Returns(PostImages);
    Context = context;

    // A null user ID asks for SYSTEM; any other ID gets the caller's restricted view.
    var factory = new Mock<IOrganizationServiceFactory>();
    factory.Setup(item => item.CreateOrganizationService(It.IsAny<Guid?>()))
        .Returns((Guid? userId) => userId == null ? service : service.AsCaller());
    var tracing = new Mock<ITracingService>();
    tracing.Setup(item => item.Trace(It.IsAny<string>(), It.IsAny<object[]>()))
        .Callback((string format, object[] args) => Traces.Add(string.Format(format, args)));
    Provider = new DictionaryServiceProvider(new Dictionary<Type, object>
    {
      [typeof(IPluginExecutionContext)] = context.Object,
      [typeof(IOrganizationServiceFactory)] = factory.Object,
      [typeof(ITracingService)] = tracing.Object,
    });
  }

  internal FakeOrganizationService Service { get; }

  internal Mock<IPluginExecutionContext> Context { get; }

  internal IServiceProvider Provider { get; }

  internal ParameterCollection InputParameters { get; }

  internal ParameterCollection OutputParameters { get; }

  internal EntityImageCollection PreImages { get; }

  internal EntityImageCollection PostImages { get; }

  internal List<string> Traces { get; } = new List<string>();

  internal Guid CorrelationId { get; }

  internal Guid OperationId { get; }

  internal DateTime OperationCreatedOn { get; }
}

internal sealed class DictionaryServiceProvider : IServiceProvider
{
  private readonly IReadOnlyDictionary<Type, object> services;

  internal DictionaryServiceProvider(IReadOnlyDictionary<Type, object> services) => this.services = services;

  public object? GetService(Type serviceType) => services.TryGetValue(serviceType, out var service) ? service : null;
}

/// <summary>
/// In-memory organization service. The instance a test creates acts as SYSTEM. <see cref="AsCaller"/>
/// returns a view of the same rows that behaves like a caller with the narrowest MCRH role: it may
/// read the complaint and nothing else, and may not write. Reads return copies limited to the
/// requested columns, like Dataverse.
/// </summary>
internal sealed class FakeOrganizationService : IOrganizationService
{
  private readonly List<Entity> entities;
  private readonly bool caller;

  internal FakeOrganizationService()
      : this(new List<Entity>(), false)
  {
  }

  private FakeOrganizationService(List<Entity> entities, bool caller)
  {
    this.entities = entities;
    this.caller = caller;
  }

  internal IReadOnlyList<Entity> Entities => entities;

  internal int UpdateCount { get; private set; }

  internal FakeOrganizationService AsCaller() => new FakeOrganizationService(entities, true);

  internal void Seed(params Entity[] seed) => entities.AddRange(seed);

  internal Entity Stored(string logicalName, Guid id) => entities.Single(item => item.LogicalName == logicalName && item.Id == id);

  public Guid Create(Entity entity)
  {
    DenyCaller("create " + entity.LogicalName);
    if (entity.Id == Guid.Empty)
    {
      entity.Id = Guid.NewGuid();
    }

    entities.Add(entity);
    return entity.Id;
  }

  public void Update(Entity entity)
  {
    DenyCaller("update " + entity.LogicalName);
    var stored = Stored(entity.LogicalName, entity.Id);
    foreach (var attribute in entity.Attributes)
    {
      stored[attribute.Key] = attribute.Value;
    }

    UpdateCount++;
  }

  public void Delete(string entityName, Guid id)
  {
    DenyCaller("delete " + entityName);
    entities.RemoveAll(item => item.LogicalName == entityName && item.Id == id);
  }

  public Entity Retrieve(string entityName, Guid id, ColumnSet columnSet)
  {
    if (entityName != "mcrh_qualitycomplaint")
    {
      DenyCaller("read " + entityName);
    }

    return Copy(Stored(entityName, id), columnSet);
  }

  public EntityCollection RetrieveMultiple(QueryBase query)
  {
    var expression = (QueryExpression)query;
    DenyCaller("query " + expression.EntityName);
    IEnumerable<Entity> result = entities.Where(item => item.LogicalName == expression.EntityName);
    foreach (var condition in expression.Criteria.Conditions)
    {
      result = result.Where(entity => Matches(entity, condition));
    }

    if (expression.TopCount.HasValue)
    {
      result = result.Take(expression.TopCount.Value);
    }

    return new EntityCollection(result.Select(item => Copy(item, expression.ColumnSet)).ToList());
  }

  public OrganizationResponse Execute(OrganizationRequest request) => throw new NotSupportedException();

  public void Associate(string entityName, Guid entityId, Relationship relationship, EntityReferenceCollection relatedEntities) => throw new NotSupportedException();

  public void Disassociate(string entityName, Guid entityId, Relationship relationship, EntityReferenceCollection relatedEntities) => throw new NotSupportedException();

  private void DenyCaller(string action)
  {
    if (caller)
    {
      throw new InvalidOperationException($"The calling user may not {action}; use the SYSTEM service.");
    }
  }

  private static Entity Copy(Entity source, ColumnSet columnSet)
  {
    var copy = new Entity(source.LogicalName, source.Id);
    foreach (var attribute in source.Attributes)
    {
      if (columnSet.AllColumns || columnSet.Columns.Contains(attribute.Key))
      {
        copy[attribute.Key] = attribute.Value;
      }
    }

    return copy;
  }

  private static bool Matches(Entity entity, ConditionExpression condition)
  {
    entity.Attributes.TryGetValue(condition.AttributeName, out var actual);
    var normalizedActual = Normalize(actual);
    var expected = condition.Values.Select(Normalize).ToArray();
    return condition.Operator switch
    {
      ConditionOperator.Equal => expected.Any(item => Equals(normalizedActual, item)),
      ConditionOperator.NotEqual => expected.All(item => !Equals(normalizedActual, item)),
      ConditionOperator.In => expected.Any(item => Equals(normalizedActual, item)),
      _ => throw new NotSupportedException($"Condition operator {condition.Operator} is not implemented by the test fake."),
    };
  }

  private static object? Normalize(object? value)
  {
    return value switch
    {
      EntityReference reference => reference.Id,
      OptionSetValue option => option.Value,
      _ => value,
    };
  }
}
