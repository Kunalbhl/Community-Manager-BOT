import assert from 'node:assert';
import { activityMiddleware, activity } from '../server/services/activityLog.service.js';
const got: any[] = [];
(activity as any).record = (e: any) => got.push(e);
const run = (method: string, url: string, status = 200) => new Promise<void>((res) => {
  const handlers: any = {};
  activityMiddleware({ method, originalUrl: url, header: () => '', user: { discordUserId: '123456789012345678' } } as any, { statusCode: status, on: (_: string, f: any) => { handlers.f = f; } } as any, () => { handlers.f?.(); res(); });
});
await run('PUT', '/api/v1/communities/c1/toolkit/settings/automod');
await run('GET', '/api/v1/communities/c1/toolkit');
await run('POST', '/api/v1/communities/c1/toolkit/role-rules/preview');
await run('DELETE', '/api/v1/communities/c1/toolkit/blacklist/abc123def456abc123def456', 200);
await run('PUT', '/api/v1/communities/c1/toolkit/settings/tickets', 500);
console.log(got.map((g) => `${g.area} | ${g.summary}`));
assert.equal(got.length, 2); assert.equal(got[1].area, 'Blacklist'); assert.equal(got[0].area, 'Moderation');
assert.equal(got[0].summary, 'Changed: automod');
console.log('activity ok');
