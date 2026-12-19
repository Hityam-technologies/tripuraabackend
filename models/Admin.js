const mongoose = require('mongoose');

const adminSchema = new mongoose.Schema(
  {
    // Only the first bootstrap account uses this. Extra admins added in the database leave it unset.
    singleton: { type: String, immutable: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true },
    avatarUrl: { type: String, default: '' },
    role: { type: String, enum: ['super_admin'], default: 'super_admin' },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
    lastLoginIp: { type: String, default: '' },
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

adminSchema.index({ singleton: 1 }, { unique: true, sparse: true });

adminSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    delete ret.__v;
    delete ret.singleton;
    delete ret.failedLoginCount;
    delete ret.lockedUntil;
    ret.id = String(ret._id);
    delete ret._id;
    return ret;
  },
});

module.exports = mongoose.model('Admin', adminSchema);
