const mongoose = require('mongoose');

const imageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    key: { type: String, default: '' },
    sortOrder: { type: Number, default: 0 },
    isPrimary: { type: Boolean, default: false },
  },
  { _id: true },
);

const bangleSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    slug: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true },
    brand: { type: String, default: 'Tripuraa Sangrahah', trim: true },
    category: { type: String, required: true, default: 'kada', index: true },
    motif: { type: String, default: 'temple', index: true },
    finish: { type: String, default: '' },
    material: { type: String, default: '' },
    description: { type: String, default: '' },
    productCode: { type: String, default: '' },
    price: { type: Number, default: 0, index: true },
    mrp: { type: Number, default: 0 },
    /** individual = one bangle; set = matched group sold / tried on together */
    listingType: {
      type: String,
      enum: ['individual', 'set'],
      default: 'individual',
      index: true,
    },
    /** How many pieces are in this listing (always 1 for individual) */
    pieceCount: { type: Number, default: 1, min: 1, max: 24 },
    /** Optional per-piece price shown alongside the set selling price */
    perPiecePrice: { type: Number, default: 0 },
    bandThickness: { type: String, enum: ['thin', 'medium', 'kada'], default: 'medium' },
    thicknessPx: { type: Number, default: 10.5 },
    palette: { type: mongoose.Schema.Types.Mixed, default: {} },
    stockStatus: { type: String, default: 'In Stock' },
    stockQuantity: { type: Number, default: 1 },
    flatImageUrl: { type: String, default: '' },
    overlayImage: { type: String, default: '' },
    overlayKey: { type: String, default: '' },
    images: { type: [imageSchema], default: [] },
    isFeatured: { type: Boolean, default: false, index: true },
    isActive: { type: Boolean, default: true, index: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

bangleSchema.index({ title: 'text', brand: 'text', motif: 'text', material: 'text', productCode: 'text' });

module.exports = mongoose.model('Bangle', bangleSchema);
