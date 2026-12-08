const express = require('express');
const { pool } = require('../db');
const { importOrdersCsv } = require('../services/importer');

const router = express.Router();

// The admin uploads the raw CSV as the request body (Content-Type: text/csv),
// not multipart — one file, no form fields, and it saves a multer dependency.
// The parser is mounted here rather than globally so it only applies to this route.
const csvBody = express.text({ type: ['text/csv', 'text/plain', 'application/octet-stream'], limit: '50mb' });

router.post('/imports', csvBody, async (req, res, next) => {
  try {
    if (typeof req.body !== 'string' || !req.body.trim()) {
      return res.status(400).json({ error: 'Upload the CSV as the request body with Content-Type: text/csv' });
    }
    const filename = String(req.query.filename || '').slice(0, 200);
    const imp = await importOrdersCsv(req.body, { filename, userId: req.user.id });
    res.status(201).json({ import: imp });
  } catch (err) {
    next(err);
  }
});

router.get('/imports', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT i.*, u.name AS imported_by_name, u.email AS imported_by_email
         FROM imports i LEFT JOIN users u ON u.id = i.imported_by
        ORDER BY i.imported_at DESC LIMIT 50`
    );
    const totals = await pool.query('SELECT count(*)::int AS orders FROM orders');
    res.json({ imports: rows, totals: totals.rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
