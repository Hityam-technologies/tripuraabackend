const sharp = require('sharp');
const { ApiError } = require('../utils/ApiError');
const { logger } = require('../config/logger');
const { getEnv } = require('../config/env');
const { getImageKit } = require('../config/imagekit');
const { storage } = require('./storage');

const PRESETS = {
  thumbnail: [{ width: 400, height: 400, crop: 'at_max', quality: 70, format: 'webp' }],
  full: [{ width: 1600, crop: 'at_max', quality: 80, format: 'auto' }],
  webp: [{ format: 'webp', quality: 'auto' }],
};

function fileExtension(originalName, kind) {
  const match = String(originalName || '').toLowerCase().match(/\.(jpe?g|png|webp|mp4|webm|mov)$/);
  if (!match) return kind === 'video' ? 'mp4' : 'jpg';
  return match[1] === 'jpeg' ? 'jpg' : match[1];
}

function contentTypeFor(extension, kind) {
  if (kind === 'video') {
    if (extension === 'webm') return 'video/webm';
    if (extension === 'mov') return 'video/quicktime';
    return 'video/mp4';
  }
  if (extension === 'png') return 'image/png';
  if (extension === 'webp') return 'image/webp';
  return 'image/jpeg';
}

function cleanFolder(folder) {
  const value = String(folder || '').trim();
  if (!/^\/[a-z0-9/_-]{1,80}$/i.test(value) || value.includes('..')) {
    throw new ApiError(400, 'BAD_FOLDER', 'That image folder is not allowed.');
  }
  return value;
}

async function assertRealImage(fileBuffer) {
  try {
    const meta = await sharp(fileBuffer, { failOn: 'error' }).metadata();
    if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format)) {
      throw new Error('unsupported format');
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'BAD_IMAGE', 'Only JPEG, PNG, and WebP images are allowed.');
  }
}

function presentUpload(stored) {
  const url = stored?.url || '';
  const key = stored?.key || '';
  const name = key.includes('/') ? key.slice(key.lastIndexOf('/') + 1) : key;
  return {
    url,
    fileId: key,
    name,
    thumbnailUrl: url,
    key,
  };
}

async function uploadAsset(fileBuffer, fileName, folder, _tags, kind = 'image') {
  const video = kind === 'video';
  const limit = video ? 80 * 1024 * 1024 : 10 * 1024 * 1024;
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new ApiError(400, 'BAD_IMAGE', video ? 'Choose a video to upload.' : 'Choose an image to upload.');
  }
  if (fileBuffer.length > limit) {
    throw new ApiError(413, 'IMAGE_TOO_LARGE', video ? 'That video is too large.' : 'That image is too large.');
  }
  const extension = fileExtension(fileName, kind);
  if (video) {
    if (!String(fileName || '').toLowerCase().match(/\.(mp4|webm|mov)$/)) {
      throw new ApiError(400, 'BAD_IMAGE', 'Use an MP4, WebM, or MOV video.');
    }
  } else {
    await assertRealImage(fileBuffer);
  }
  const env = getEnv();
  if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER !== 's3') {
    throw new ApiError(
      503,
      'STORAGE_NOT_CONFIGURED',
      'Catalog photos are stored in the R2 bucket. Set STORAGE_DRIVER=s3.',
    );
  }
  const destination = cleanFolder(folder).replace(/^\//, '');
  try {
    const stored = await storage().put({
      buffer: fileBuffer,
      visibility: 'public',
      extension,
      contentType: contentTypeFor(extension, kind),
      folder: destination,
    });
    if (!stored.url) {
      await storage().delete(stored.key).catch(() => null);
      throw new ApiError(
        502,
        'MEDIA_UPLOAD_FAILED',
        'The file was saved, but the bucket has no public web address. Set S3_PUBLIC_BASE_URL.',
      );
    }
    return presentUpload(stored);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    logger.error('r2 upload failed', { message: error.message });
    throw new ApiError(502, 'MEDIA_UPLOAD_FAILED', 'The image service could not store that file.');
  }
}

async function uploadFile(fileBuffer, fileName, folder, tags) {
  return uploadAsset(fileBuffer, fileName, folder, tags, 'image');
}

function isLegacyImageKitId(fileId) {
  // Older rows store an ImageKit id. New rows store a bucket path such as sarees/photo.jpg.
  return !String(fileId).includes('/') && !String(fileId).includes('\\');
}

async function deleteFile(fileId) {
  const raw = String(fileId || '').trim();
  if (!raw) return false;
  if (isLegacyImageKitId(raw)) {
    const id = raw.replace(/^imagekit:/, '').trim();
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(id)) {
      throw new ApiError(400, 'BAD_FILE', 'That image id is not valid.');
    }
    const imagekit = getImageKit();
    try {
      await imagekit.deleteFile(id);
      return true;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      logger.error('imagekit delete failed', { message: error.message });
      throw new ApiError(502, 'MEDIA_DELETE_FAILED', 'The image service could not delete that file.');
    }
  }
  if (raw.includes('..') || raw.startsWith('/') || raw.includes('\\')) {
    throw new ApiError(400, 'BAD_FILE', 'That image id is not valid.');
  }
  try {
    await storage().delete(raw);
    return true;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    logger.error('r2 delete failed', { message: error.message });
    throw new ApiError(502, 'MEDIA_DELETE_FAILED', 'The image service could not delete that file.');
  }
}

function getOptimizedUrl(pathOrUrl, transformations) {
  const value = String(pathOrUrl || '').trim();
  if (!value) throw new ApiError(400, 'BAD_IMAGE', 'Choose an image to resize.');
  if (/^https?:\/\//i.test(value) && !/^https?:\/\/ik\.imagekit\.io\//i.test(value)) return value;
  const transformation = Array.isArray(transformations)
    ? transformations
    : (PRESETS[transformations] || PRESETS.webp);
  const imagekit = getImageKit();
  const absolute = /^https?:\/\//i.test(value);
  return imagekit.url({
    ...(absolute ? { src: value } : { path: value.startsWith('/') ? value : `/${value}` }),
    transformation,
  });
}

function clientAuthentication() {
  const imagekit = getImageKit();
  const env = getEnv();
  const params = imagekit.getAuthenticationParameters();
  return {
    token: params.token,
    expire: params.expire,
    signature: params.signature,
    publicKey: env.IMAGEKIT_PUBLIC_KEY,
    urlEndpoint: String(env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/\/?$/, '/'),
  };
}

module.exports = {
  uploadFile,
  uploadAsset,
  deleteFile,
  getOptimizedUrl,
  clientAuthentication,
};
