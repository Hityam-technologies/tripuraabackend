const mongoose = require('mongoose');

const bangleCategorySchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    slug: { type: String, required: true, unique: true },
    label: { type: String, required: true, trim: true },
    icon: { type: String, default: 'ellipse-outline' },
    coverImageUrl: { type: String, default: '' },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

bangleCategorySchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.__v;
    delete ret._id;
    return ret;
  },
});

module.exports = mongoose.model('BangleCategory', bangleCategorySchema);
