function createCollaborationNotifier({ eventHub, auditRepository, logger = console } = {}) {
  async function recordChange({
    topics,
    resourceType,
    resourceId,
    operation,
    changedFields = [],
    auditContext,
  }) {
    try {
      if (auditRepository && resourceType && resourceId !== undefined) {
        await auditRepository.record({
          topics,
          resourceType,
          resourceId,
          operation,
          changedFields,
          auditContext,
        });
      }
    } catch (error) {
      logger.error("Collaboration audit write failed", error);
    }

    const recipients = eventHub?.publish({ topics, resourceType, resourceId, operation }) || 0;
    logger.info?.("Collaboration change published", {
      topics,
      resourceType,
      resourceId,
      operation,
      recipients,
    });
  }

  return {
    recordChange,
  };
}

module.exports = {
  createCollaborationNotifier,
};
