const mongoose = require('mongoose');
const Bonus = require('../models/Bonus');
const Partner = require('../models/Partner');
const Client = require('../models/Client');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('./activityLogService');

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolvePartnerAndClient(payload) {
  if (!mongoose.isValidObjectId(payload.partnerId)) {
    throw new AppError('Valid partner is required.', 400);
  }
  const partnerDoc = await Partner.findOne({ _id: payload.partnerId, isDeleted: false }).lean();
  if (!partnerDoc) {
    throw new AppError('Selected partner was not found.', 404);
  }

  let clientDoc = null;
  if (payload.clientId) {
    if (!mongoose.isValidObjectId(payload.clientId)) {
      throw new AppError('Invalid client selected.', 400);
    }
    clientDoc = await Client.findOne({ _id: payload.clientId, isDeleted: false }).lean();
    if (!clientDoc) {
      throw new AppError('Selected client was not found.', 404);
    }
  } else if (payload.username) {
    clientDoc = await Client.findOne({
      isDeleted: false,
      usernameNormalized: String(payload.username).trim().toLowerCase(),
    }).lean();
  }

  const resolvedUsername = clientDoc
    ? clientDoc.username
    : String(payload.username || '').trim();
  if (!resolvedUsername) {
    throw new AppError('Please select a Client or enter a Username.', 400);
  }

  const bonusDate = payload.bonusDate ? new Date(payload.bonusDate) : new Date();
  if (Number.isNaN(bonusDate.getTime())) {
    throw new AppError('Invalid bonus date.', 400);
  }

  return {
    partnerDoc,
    clientDoc,
    resolvedUsername,
    bonusDate,
  };
}

async function listBonuses({
  search = '',
  partnerId = '',
  clientId = '',
  startDate = '',
  endDate = '',
  page = 1,
  limit = 50,
} = {}) {
  const query = { isDeleted: false };
  if (partnerId && mongoose.isValidObjectId(partnerId)) {
    query.partner = new mongoose.Types.ObjectId(partnerId);
  }
  if (clientId && mongoose.isValidObjectId(clientId)) {
    query.client = new mongoose.Types.ObjectId(clientId);
  }
  if (startDate || endDate) {
    query.bonusDate = {};
    if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      query.bonusDate.$gte = s;
    }
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      query.bonusDate.$lte = e;
    }
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [
      { partnerNameSnapshot: rx },
      { clientNameSnapshot: rx },
      { usernameSnapshot: rx },
      { site: rx },
      { bonusType: rx },
      { notes: rx },
    ];
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const skip = (safePage - 1) * safeLimit;

  const [items, total, agg] = await Promise.all([
    Bonus.find(query)
      .populate('partner', 'partnerName username')
      .populate('client', 'clientName username status')
      .sort({ bonusDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Bonus.countDocuments(query),
    Bonus.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const summary = agg[0]
    ? { totalAmount: Number((agg[0].totalAmount || 0).toFixed(2)), count: agg[0].count || 0 }
    : { totalAmount: 0, count: 0 };

  return {
    items,
    summary,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function createBonus(payload) {
  const { partnerDoc, clientDoc, resolvedUsername, bonusDate } = await resolvePartnerAndClient(payload);

  const bonus = await Bonus.create({
    bonusDate,
    partner: partnerDoc._id,
    partnerNameSnapshot: partnerDoc.partnerName,
    client: clientDoc ? clientDoc._id : null,
    clientNameSnapshot: clientDoc ? clientDoc.clientName : resolvedUsername,
    usernameSnapshot: resolvedUsername,
    site: String(payload.site || (clientDoc ? clientDoc.defaultSite : '') || '').trim(),
    bonusType: String(payload.bonusType || '').trim(),
    amount: Number(Number(payload.amount).toFixed(2)),
    notes: String(payload.notes || '').trim(),
  });

  await logActivity({
    action: 'BONUS_CREATED',
    entityType: 'Bonus',
    entityId: bonus._id,
    summary: `Bonus recorded: "${partnerDoc.partnerName}" gave ${bonus.amount} to "${resolvedUsername}"`,
    newValues: bonus.toObject(),
  });

  return bonus;
}

async function updateBonus(id, payload) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid bonus ID.', 400);
  }
  const existing = await Bonus.findOne({ _id: id, isDeleted: false });
  if (!existing) {
    throw new AppError('Bonus entry not found.', 404);
  }

  const prev = existing.toObject();
  const { partnerDoc, clientDoc, resolvedUsername, bonusDate } = await resolvePartnerAndClient(payload);

  existing.bonusDate = bonusDate;
  existing.partner = partnerDoc._id;
  existing.partnerNameSnapshot = partnerDoc.partnerName;
  existing.client = clientDoc ? clientDoc._id : null;
  existing.clientNameSnapshot = clientDoc ? clientDoc.clientName : resolvedUsername;
  existing.usernameSnapshot = resolvedUsername;
  existing.site = String(payload.site || '').trim();
  existing.bonusType = String(payload.bonusType || '').trim();
  existing.amount = Number(Number(payload.amount).toFixed(2));
  existing.notes = String(payload.notes || '').trim();
  await existing.save();

  await logActivity({
    action: 'BONUS_UPDATED',
    entityType: 'Bonus',
    entityId: existing._id,
    summary: `Updated bonus entry: "${partnerDoc.partnerName}" → "${resolvedUsername}" (${existing.amount})`,
    previousValues: prev,
    newValues: existing.toObject(),
  });

  return existing;
}

async function deleteBonus(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid bonus ID.', 400);
  }
  const existing = await Bonus.findOne({ _id: id, isDeleted: false });
  if (!existing) {
    throw new AppError('Bonus entry not found.', 404);
  }

  const prev = existing.toObject();
  existing.isDeleted = true;
  existing.deletedAt = new Date();
  await existing.save();

  await logActivity({
    action: 'BONUS_DELETED',
    entityType: 'Bonus',
    entityId: existing._id,
    summary: `Deleted bonus entry: "${existing.partnerNameSnapshot}" → "${existing.usernameSnapshot}" (${existing.amount})`,
    previousValues: prev,
  });

  return { deleted: true, id: existing._id };
}

module.exports = {
  listBonuses,
  createBonus,
  updateBonus,
  deleteBonus,
};
