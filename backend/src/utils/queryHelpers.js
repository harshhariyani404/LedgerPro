const mongoose = require('mongoose');

/**
 * Builds a MongoDB date-range filter object ({ [field]: { $gte, $lte } }) only when at least one
 * valid Date is provided. Invalid or empty date strings are ignored instead of causing CastError.
 */
function buildDateRangeFilter(field, startDate, endDate) {
  if (!startDate && !endDate) return null;
  const range = {};
  if (startDate) {
    const s = new Date(startDate);
    if (!Number.isNaN(s.getTime())) {
      s.setHours(0, 0, 0, 0);
      range.$gte = s;
    }
  }
  if (endDate) {
    const e = new Date(endDate);
    if (!Number.isNaN(e.getTime())) {
      e.setHours(23, 59, 59, 999);
      range.$lte = e;
    }
  }
  return Object.keys(range).length > 0 ? { [field]: range } : null;
}

/** Converts a valid ObjectId string/instance into a mongoose Types.ObjectId, or returns null. */
function toObjectIdOrNull(value) {
  if (!value) return null;
  if (!mongoose.isValidObjectId(value)) return null;
  return new mongoose.Types.ObjectId(value);
}

/** Normalizes legacy/unknown paymentFormat values to the schema enum ('', 'MONEY', 'TOKEN'). */
function normalizePaymentFormat(value) {
  const upper = String(value || '').trim().toUpperCase();
  return upper === 'MONEY' || upper === 'TOKEN' ? upper : '';
}

module.exports = {
  buildDateRangeFilter,
  toObjectIdOrNull,
  normalizePaymentFormat,
};
