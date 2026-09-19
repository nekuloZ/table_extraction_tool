function createCollaborationAuditRepository(pool) {
  async function record(input, executor = pool) {
    const result = await executor.query(
      `
        INSERT INTO collaboration_audit (
          resource_type, resource_id, operation, topics,
          changed_fields, ip_fingerprint, ip_mask, employee_user_id, employee_name
        )
        VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9)
        RETURNING *
      `,
      [
        input.resourceType,
        String(input.resourceId),
        input.operation,
        JSON.stringify(input.topics || []),
        JSON.stringify(input.changedFields || []),
        input.auditContext?.ipFingerprint || null,
        input.auditContext?.ipMask || "unknown",
        input.auditContext?.employeeUserId ?? null,
        input.auditContext?.employeeName ?? null,
      ]
    );
    return result.rows[0];
  }

  return {
    record,
    async latestForResource(resourceType, resourceId) {
      const result = await pool.query(
        `
          SELECT *
          FROM collaboration_audit
          WHERE resource_type = $1 AND resource_id = $2
          ORDER BY id DESC
          LIMIT 1
        `,
        [resourceType, String(resourceId)]
      );
      return result.rows[0] || null;
    },
    async cleanupExpired(days = 90) {
      const result = await pool.query(
        `DELETE FROM collaboration_audit WHERE created_at < NOW() - ($1::text || ' days')::interval`,
        [Math.max(1, Number(days) || 90)]
      );
      return result.rowCount;
    },
  };
}

module.exports = {
  createCollaborationAuditRepository,
};
