(function (root) {
  "use strict";

  var fields = [
    "mcrh_calculatedrisk",
    "mcrh_responsedueatutc",
    "mcrh_lifecycle",
    "mcrh_closurereadiness",
    "mcrh_blockercount",
    "mcrh_warningcount",
    "mcrh_integrationstate"
  ];

  var choices = {
    risk: { high: 100000002, critical: 100000003 },
    lifecycle: { closureReview: 100000006, closed: 100000007, cancelled: 100000008 },
    closure: { unknown: 100000000, blocked: 100000001, warning: 100000002, ready: 100000003 },
    integration: { notRequired: 100000000 }
  };

  var notificationIds = {
    risk: "mcrh_quality_guidance_risk",
    sla: "mcrh_quality_guidance_sla",
    closure: "mcrh_quality_guidance_closure"
  };

  var boundForms = [];

  function countLabel(value, singular) {
    var count = Number.isInteger(value) && value >= 0 ? value : 0;
    return count + " " + singular + (count === 1 ? "" : "s");
  }

  function asTimestamp(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value.getTime();
    if (typeof value === "string" || typeof value === "number") {
      var timestamp = new Date(value).getTime();
      return Number.isNaN(timestamp) ? null : timestamp;
    }
    return null;
  }

  function evaluateGuidance(snapshot, now) {
    var data = snapshot || {};
    var notifications = [];
    var nowTimestamp = asTimestamp(now) === null ? Date.now() : asTimestamp(now);
    var terminal = data.lifecycle === choices.lifecycle.closed || data.lifecycle === choices.lifecycle.cancelled;
    var highRisk = data.risk === choices.risk.high || data.risk === choices.risk.critical;

    if (highRisk) {
      notifications.push({
        id: notificationIds.risk,
        level: "WARNING",
        message: "High or critical calculated risk: review customer impact and the server-populated response due time."
      });
    }

    var dueTimestamp = asTimestamp(data.responseDueAtUtc);
    if (!terminal && dueTimestamp !== null) {
      var remainingHours = (dueTimestamp - nowTimestamp) / 3600000;
      if (remainingHours < 0) {
        notifications.push({
          id: notificationIds.sla,
          level: "WARNING",
          message: "Response SLA is overdue. This is client guidance; server-side rules remain authoritative."
        });
      } else if (remainingHours <= 24) {
        notifications.push({
          id: notificationIds.sla,
          level: "INFO",
          message: "Response SLA is due within 24 hours. Review the server-populated due time."
        });
      }
    }

    if (data.lifecycle === choices.lifecycle.closureReview) {
      if (data.closureReadiness === choices.closure.blocked) {
        notifications.push({
          id: notificationIds.closure,
          level: "WARNING",
          message: "Cached closure readiness is Blocked (" + countLabel(data.blockerCount, "blocker") + "). Use the server evaluation details before attempting closure."
        });
      } else if (data.closureReadiness === choices.closure.warning) {
        notifications.push({
          id: notificationIds.closure,
          level: "WARNING",
          message: "Cached closure readiness has " + countLabel(data.warningCount, "warning") + ". Review the server evaluation details."
        });
      } else if (data.closureReadiness === choices.closure.ready) {
        notifications.push({
          id: notificationIds.closure,
          level: "INFO",
          message: "Cached closure readiness is Ready. Final closure is still revalidated by the server."
        });
      } else {
        notifications.push({
          id: notificationIds.closure,
          level: "INFO",
          message: "Closure readiness has not completed. Run the server evaluation before attempting closure."
        });
      }
    }

    return {
      notifications: notifications,
      integrationTabVisible: data.integrationState !== choices.integration.notRequired
    };
  }

  function readValue(formContext, logicalName) {
    var attribute = formContext.getAttribute(logicalName);
    return attribute && typeof attribute.getValue === "function" ? attribute.getValue() : null;
  }

  function readSnapshot(formContext) {
    return {
      risk: readValue(formContext, "mcrh_calculatedrisk"),
      responseDueAtUtc: readValue(formContext, "mcrh_responsedueatutc"),
      lifecycle: readValue(formContext, "mcrh_lifecycle"),
      closureReadiness: readValue(formContext, "mcrh_closurereadiness"),
      blockerCount: readValue(formContext, "mcrh_blockercount"),
      warningCount: readValue(formContext, "mcrh_warningcount"),
      integrationState: readValue(formContext, "mcrh_integrationstate")
    };
  }

  function applyGuidance(formContext, guidance) {
    Object.keys(notificationIds).forEach(function (key) {
      formContext.ui.clearFormNotification(notificationIds[key]);
    });

    guidance.notifications.forEach(function (notification) {
      formContext.ui.setFormNotification(notification.message, notification.level, notification.id);
    });

    var integrationTab = formContext.ui.tabs && formContext.ui.tabs.get("tab_integration");
    if (integrationTab && typeof integrationTab.setVisible === "function") {
      integrationTab.setVisible(guidance.integrationTabVisible);
    }
  }

  function refresh(executionContext) {
    if (!executionContext || typeof executionContext.getFormContext !== "function") return;
    var formContext = executionContext.getFormContext();
    if (!formContext || typeof formContext.getAttribute !== "function" || !formContext.ui) return;
    applyGuidance(formContext, evaluateGuidance(readSnapshot(formContext)));
  }

  function bindOnChange(formContext) {
    if (boundForms.indexOf(formContext) !== -1) return;

    fields.forEach(function (logicalName) {
      var attribute = formContext.getAttribute(logicalName);
      if (attribute && typeof attribute.addOnChange === "function") attribute.addOnChange(refresh);
    });

    boundForms.push(formContext);
  }

  function onLoad(executionContext) {
    if (!executionContext || typeof executionContext.getFormContext !== "function") return;
    var formContext = executionContext.getFormContext();
    if (!formContext || typeof formContext.getAttribute !== "function" || !formContext.ui) return;
    bindOnChange(formContext);
    refresh(executionContext);
  }

  root.Mcrh = root.Mcrh || {};
  root.Mcrh.QualityComplaintForm = Object.freeze({
    onLoad: onLoad,
    refresh: refresh,
    evaluateGuidance: evaluateGuidance
  });
})(typeof globalThis !== "undefined" ? globalThis : this);
