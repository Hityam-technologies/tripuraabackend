const mongoose = require('mongoose');

const bangleStudioEventSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['session', 'save', 'unsave'], required: true },
    stackIds: { type: [String], default: [] },
    stackSize: { type: Number, default: 0 },
    skinToneId: { type: String, default: '' },
    category: { type: String, default: '' },
  },
  { timestamps: true },
);

bangleStudioEventSchema.index({ createdAt: -1 });
bangleStudioEventSchema.index({ type: 1, createdAt: -1 });

module.exports = mongoose.model('BangleStudioEvent', bangleStudioEventSchema);
