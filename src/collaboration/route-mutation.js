async function notifyMutation({
  collaboration,
  request,
  data,
  resourceType,
  operation,
  topics,
  changedFields = [],
  resourceId: explicitResourceId,
}) {
  if (!collaboration) return;
  const resourceId = explicitResourceId ?? data?.id ?? data?.sheetId ?? request.params?.id ?? request.params?.token;
  if (resourceId === undefined || resourceId === null) return;
  await collaboration.recordChange({
    topics,
    resourceType,
    resourceId,
    operation,
    changedFields,
    auditContext: request.collaborationAudit,
  });
}

module.exports = {
  notifyMutation,
};
