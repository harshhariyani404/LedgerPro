const ActivityLog = require('../models/ActivityLog');

async function logActivity({
  action,
  entityType,
  entityId = null,
  summary,
  previousValues = null,
  newValues = null,
  metadata = null,
}) {
  try {
    return await ActivityLog.create({
      action,
      entityType,
      entityId: entityId ? String(entityId) : null,
      summary,
      previousValues,
      newValues,
      metadata,
    });
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[ActivityLog] Failed to persist activity log:', err.message);
    }
    return null;
  }
}

async function listActivityLogs({
  page = 1,
  limit = 25,
  action,
  entityType,
  search,
  startDate,
  endDate,
} = {}) {
  const query = {};
  if (action) query.action = action;
  if (entityType) query.entityType = entityType;
  if (search) {
    query.summary = { $regex: String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  }
  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) query.createdAt.$gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      query.createdAt.$lte = end;
    }
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    ActivityLog.find(query).sort({ createdAt: -1 }).skip(skip).limit(safeLimit).lean(),
    ActivityLog.countDocuments(query),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

module.exports = {
  logActivity,
  listActivityLogs,
};
