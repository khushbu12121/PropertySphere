// In-app notifications are written in the same transaction as the business change;
// email delivery is queued as a background job (mock email adapter) so failures never break the workflow.
const { enqueue } = require('./jobs');

async function notify(db, userId, { type, title, body, link, email = false }) {
  if (!userId) return;
  await db.query(`INSERT INTO notifications (user_id, type, title, body, link) VALUES ($1,$2,$3,$4,$5)`, [userId, type, title, body, link || null]);
  if (email) await enqueue(db, 'send_email', { userId, subject: title, body });
}

module.exports = { notify };
