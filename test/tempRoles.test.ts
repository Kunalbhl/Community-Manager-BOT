import assert from 'node:assert';
import { toMs } from '../server/services/toolkit/tempRoles.service.js';
assert.equal(toMs(2, 'days'), 172_800_000); assert.equal(toMs(3, 'hours'), 10_800_000); assert.equal(toMs(5, 'minutes'), 300_000); assert.equal(toMs(0, 'days'), 86_400_000);
console.log('tempRoles ok');
