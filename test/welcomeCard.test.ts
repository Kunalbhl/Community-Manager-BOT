import assert from 'node:assert';
import fs from 'node:fs';
import { renderWelcomeCard, fillCard } from '../server/services/welcomeCard.service.js';
const b = await renderWelcomeCard({ name: 'magmacold', title: fillCard('{{memberName}} just joined the server', { memberName: 'magmacold' }), subtitle: fillCard('Member #{{memberCount}}', { memberCount: 53 }) });
assert.ok(b.length > 5000, 'png too small');
assert.equal(b.subarray(1, 4).toString(), 'PNG');
if (process.env.CARD_OUT) fs.writeFileSync(process.env.CARD_OUT, b);
console.log('welcomeCard ok', b.length);
