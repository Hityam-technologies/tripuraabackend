const mongoose = require('mongoose');

const bangleStudioLookSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    signature: { type: String, required: true },
    title: { type: String, default: '', maxlength: 80 },
    stackIds: { type: [String], required: true },
    skinToneId: { type: String, default: 'wheatish', maxlength: 40 },
  },
  { timestamps: true },
);

bangleStudioLookSchema.index({ userId: 1, signature: 1 }, { unique: true });

module.exports = mongoose.model('BangleStudioLook', bangleStudioLookSchema);
