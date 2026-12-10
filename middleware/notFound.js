const { ApiError } = require('../utils/ApiError');
const { logger } = require('../config/logger');

function notFound(req, _res, next) {
  // Keep the path in the server log. Shoppers should see a sentence they can act on.
  logger.warn('route not found', { method: req.method, url: req.originalUrl });
  next(new ApiError(404, 'NOT_FOUND', 'We could not load this right now. Please try again.'));
}

module.exports = { notFound };
