const express = require('express');
const media = require('../services/media');
const { requireUser } = require('../middleware/auth');

const router = express.Router();

// Public: the storefront and petal hq load images through here.
router.get(/^\/media\/(.+)$/, async (req, res, next) => {
  try {
    // Express has already percent-decoded the path.
    await media.serve(req.params[0], res);
  } catch (err) {
    next(err);
  }
});

// Staff upload. The image is the raw request body (Content-Type: image/*),
// streamed to brew-bucket. No body parser touches it: the JSON parser on this
// router only reads application/json, which an image never is.
router.post('/media', requireUser, async (req, res, next) => {
  try {
    const out = await media.uploadStream(req, {
      filename: req.query.filename,
      contentType: req.get('content-type'),
      size: Number(req.get('content-length')),
      userId: req.user.id,
    });
    res.status(201).json(out);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
