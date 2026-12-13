/**
 * Shared bangle set / piece pricing helpers for cart and checkout.
 */

function isSet(doc) {
  return Boolean(doc && doc.listingType === 'set');
}

function canBuyPiece(doc) {
  return isSet(doc) && Boolean(doc.alsoAvailableIndividually);
}

function resolvePurchaseMode(doc, requested) {
  if (!isSet(doc)) return 'piece';
  if (requested === 'piece' && canBuyPiece(doc)) return 'piece';
  return 'set';
}

function unitPrice(doc, purchaseMode) {
  if (!doc) return 0;
  const mode = resolvePurchaseMode(doc, purchaseMode);
  if (mode === 'piece' && canBuyPiece(doc)) {
    return Math.max(0, Number(doc.perPiecePrice) || 0);
  }
  return Math.max(0, Number(doc.price) || 0);
}

function purchaseLabel(doc, purchaseMode) {
  const mode = resolvePurchaseMode(doc, purchaseMode);
  if (mode === 'piece') {
    return isSet(doc) ? 'Single piece' : 'Individual';
  }
  const count = Math.min(24, Math.max(2, Number(doc?.pieceCount) || 2));
  return `Full set of ${count}`;
}

module.exports = {
  isSet,
  canBuyPiece,
  resolvePurchaseMode,
  unitPrice,
  purchaseLabel,
};
