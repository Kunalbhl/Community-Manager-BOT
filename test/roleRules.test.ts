import assert from 'node:assert/strict';
import { evaluateRules } from '../server/services/toolkit/roleRules.service.js';
const base = { enabled: true, addRoleIds: [], removeRoleIds: [] };
const app = { recruiterCodeUsed: 'DONS12', screeningScore: 80, applicantDiscordUserId: '175928847299117063', answers: [{ questionText: 'Age', answerText: '20' }] };
const m = (rules: any[], ctx = {}) => evaluateRules(rules, app, ctx).map((d) => d.matched);
assert.deepEqual(m([{ ...base, id: 'a', name: 'a', condition: { type: 'ANY_RECRUITER_CODE' } }]), [true]); // legacy
assert.deepEqual(m([{ ...base, id: 'a', name: 'a', conditions: [{ type: 'CODE_PREFIX', prefix: 'dons' }, { type: 'SCORE_AT_LEAST', percent: 90 }], match: 'ALL' }]), [false]);
assert.deepEqual(m([{ ...base, id: 'a', name: 'a', conditions: [{ type: 'CODE_PREFIX', prefix: 'dons' }, { type: 'SCORE_AT_LEAST', percent: 90 }], match: 'ANY' }]), [true]);
assert.deepEqual(m([{ ...base, id: 'a', name: 'a', conditions: [{ type: 'ANSWER_EQUALS', question: 'age', value: '20' }] }, { ...base, id: 'b', name: 'b', conditions: [{ type: 'RULE_MATCHED', ruleId: 'a', not: true }] }]), [true, false]);
assert.deepEqual(m([{ ...base, id: 'a', name: 'a', stopAfter: true, conditions: [{ type: 'ALWAYS' }] }, { ...base, id: 'b', name: 'b', conditions: [{ type: 'ALWAYS' }] }]), [true, false]);
assert.deepEqual(m([{ ...base, id: 'a', name: 'a', conditions: [{ type: 'HAS_ROLE', roleId: '1', not: true }] }], { memberRoleIds: ['1'] }), [false]);
assert.deepEqual(m([{ ...base, id: 'a', name: 'a', conditions: [{ type: 'ACCOUNT_AGE_DAYS', days: 30 }] }]), [true]);
assert.deepEqual(m([{ ...base, id: 'a', name: 'a', conditions: [{ type: 'ANY_RECRUITER_CODE', not: true }] }, { ...base, id: 'b', name: 'b', conditions: [{ type: 'RULE_MATCHED', ruleId: '', not: true }] }]), [false, true]);
console.log('roleRules ok');
