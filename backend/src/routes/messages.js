// Contact-form inbox for petal hq (signed-in staff only).
const express = require('express');
const { pool } = require('../db');

const router = express.Router();

router.get('/messages', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, form, page, email, name, fields, read_at, created_at
         FROM contact_messages ORDER BY created_at DESC LIMIT 200`
    );
    const unread = rows.filter((r) => !r.read_at).length;
    res.json({ messages: rows, unread });
  } catch (err) {
    next(err);
  }
});

router.patch('/messages/:id', express.json(), async (req, res, next) => {
  try {
    const read = !!req.body?.read;
    const { rows } = await pool.query(
      `UPDATE contact_messages SET read_at = CASE WHEN $2 THEN COALESCE(read_at, now()) ELSE NULL END
        WHERE id = $1 RETURNING id, read_at`,
      [req.params.id, read]
    );
    if (!rows.length) return res.status(404).json({ error: 'Message not found' });
    res.json({ message: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
