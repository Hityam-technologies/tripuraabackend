const mongoose = require('mongoose');

const lookSlotSchema = new mongoose.Schema(
  {
    bangleId: { type: String, required: true },
    wearMode: { type: String, enum: ['set', 'piece'], default: 'set' },
    wristX: { type: Number, default: null },
    wristY: { type: Number, default: null },
  },
  { _id: false },
);

const bangleStudioLookSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    signature: { type: String, required: true },
    title: { type: String, default: '', maxlength: 80 },
    /** Catalog product ids on the wrist (compat + fast signature) */
    stackIds: { type: [String], required: true },
    /** Full placement for try-on restore (includes optional wristX / wristY) */
    slots: { type: [lookSlotSchema], default: [] },
    skinToneId: { type: String, default: 'wheatish', maxlength: 40 },
  },
  { timestamps: true },
);

bangleStudioLookSchema.index({ userId: 1, signature: 1 }, { unique: true });

module.exports = mongoose.model('BangleStudioLook', bangleStudioLookSchema);
