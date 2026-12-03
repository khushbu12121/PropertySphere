// SIMULATED e-signature sandbox. Envelopes are NOT legally binding; signatures are recorded as sandbox events only.
// Completion arrives via a signed webhook (POST /api/v1/integrations/esign/webhook) or the tenant "sign" action,
// which emits the same event through this adapter.
const crypto = require('crypto');

function createEnvelope({ leaseId, signerEmail }) {
  return {
    envelopeId: `sbx_env_${crypto.createHash('sha1').update(leaseId + Date.now()).digest('hex').slice(0, 16)}`,
    signerEmail,
    status: 'sent',
    legallyBinding: false,
  };
}

function completionEvent(envelopeId, leaseId) {
  return { id: `evt_${crypto.randomBytes(8).toString('hex')}`, type: 'envelope.completed', data: { envelopeId, leaseId } };
}

module.exports = { name: 'sandbox', createEnvelope, completionEvent };
