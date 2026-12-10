const mongoose = require('mongoose');

const bangleStudioSummarySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    sessions: { type: Number, default: 0 },
    looksSaved: { type: Number, default: 0 },
    lastStackSize: { type: Number, default: 0 },
    favoriteCategory: { type: String, default: '' },
    lastVisitAt: { type: Date, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.model('BangleStudioSummary', bangleStudioSummarySchema);
