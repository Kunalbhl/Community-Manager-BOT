import React from 'react';
import { Card } from './ServerToolsView.js';
import { FileImportCard } from '../../common/FileImportCard.js';
import { fetchPeople } from '../../../lib/memberList.js';

/**
 * Move from another bot: bring each member's current XP / level and reward balance over.
 * Every value is saved where the bot already keeps it (XP in Levels, balances in the Rewards wallet),
 * so nothing is shown twice. Invites made before the bot go in the recruiter-code template.
 */
const COLUMNS = [
  { key: 'discordId', title: 'Discord ID', hint: 'The member’s Discord ID (or use the username column)' },
  { key: 'username', title: 'Discord name', hint: 'Their Discord username (filled in for you)' },
  { key: 'nickname', title: 'Nickname', hint: 'Their server nickname. Change it and the bot renames them in Discord' },
  { key: 'xp', title: 'XP', hint: 'Their current total XP' },
  { key: 'level', title: 'Level', hint: 'The level counts most. If the XP does not fit this level, the bot sets the XP for that level for you' },
  { key: 'rewardItem', title: 'Reward item', hint: 'Name of the reward item, as in Rewards → Wallet' },
  { key: 'rewardBalance', title: 'Reward balance', hint: 'How many they have right now' },
] as const;

export function MemberImportView({ communityId }: { communityId: string }) {
  const send = async (rows: any[]) => {
    const r = await fetch(`/api/v1/communities/${encodeURIComponent(communityId)}/features/members/import`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'x-community-id': communityId }, body: JSON.stringify({ rows }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) throw new Error(j?.error?.message || j?.message || 'Something went wrong.');
    return j.data;
  };
  const template = async () => {
    const { default: writeXlsxFile } = await import('write-excel-file');
    const header = COLUMNS.map((c) => ({ value: c.title, fontWeight: 'bold' as const }));
    const people = await fetchPeople(communityId);
    const body = people.map((p) => [p.id, p.username, p.shownName || p.nickname || p.displayName || p.username, p.xp ?? '', '', '', ''].map((v) => ({ type: String, value: String(v) })));
    await writeXlsxFile([header, ...body] as any, { fileName: 'member-data-template.xlsx', columns: COLUMNS.map(() => ({ width: 22 })) } as any);
  };
  return (
    <div className="space-y-6">
      <Card title="Move members from another bot" desc="Bring each member’s current XP or level, reward balance and nickname, so your server carries on exactly where it was. The template already lists everyone in your server (people only, no bots) with their Discord name, ID and nickname. Fill the columns you need, then upload it. Works with .xlsx or .csv.">
        <FileImportCard columns={COLUMNS} requiredKey="discordId" fillKeys={['xp', 'level', 'nickname', 'rewardBalance']} onTemplate={template}
          send={send}
          summarize={(all) => `Import finished: ${all.filter((r) => r.result === 'updated').length} members updated, ${all.filter((r) => r.result === 'skipped').length} unchanged, ${all.filter((r) => r.result === 'error').length} with problems.`} />
        <ul className="mt-4 space-y-1 text-sm text-slate-600">
          <li>• XP goes to <b>Levels</b> and the level roles are given straight away. Balances go to the <b>Rewards wallet</b>.</li>
          <li>• Rows you leave empty are ignored. A changed <b>Nickname</b> is set in Discord (only for members below the bot’s role).</li>
          <li>• Uploading the same file again changes nothing: the numbers are set, not added.</li>
          <li>• Invites a recruiter made before the bot go in <b>Recruitment → Recruiters &amp; codes → Import</b> (column “Uses so far”).</li>
        </ul>
      </Card>
    </div>
  );
}
