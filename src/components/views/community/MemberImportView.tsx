import React from 'react';
import { Card } from './ServerToolsView.js';
import { FileImportCard } from '../../common/FileImportCard.js';

/**
 * Move from another bot: bring each member's current XP / level and reward balance over.
 * Every value is saved where the bot already keeps it (XP in Levels, balances in the Rewards wallet),
 * so nothing is shown twice. Invites made before the bot go in the recruiter-code template.
 */
const COLUMNS = [
  { key: 'discordId', title: 'Discord ID', hint: 'The member’s Discord ID (or use the username column)' },
  { key: 'username', title: 'Username', hint: 'Exact Discord username, if no ID' },
  { key: 'xp', title: 'XP', hint: 'Their current total XP' },
  { key: 'level', title: 'Level', hint: 'Only if you do not have XP: the XP for that level is filled in' },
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
    const sample = ['123456789012345678', '', '4200', '', 'Coins', '150'].map((v) => ({ type: String, value: v }));
    await writeXlsxFile([header, sample] as any, { fileName: 'member-data-template.xlsx', columns: COLUMNS.map(() => ({ width: 22 })) } as any);
  };
  return (
    <div className="space-y-6">
      <Card title="Move members from another bot" desc="Bring each member’s current XP or level and reward balance, so your server carries on exactly where it was. Download the template, fill one row per member, then upload it. Works with .xlsx or .csv.">
        <FileImportCard columns={COLUMNS} requiredKey="discordId" onTemplate={template}
          send={send}
          summarize={(all) => `Import finished: ${all.filter((r) => r.result === 'updated').length} members updated, ${all.filter((r) => r.result === 'error').length} with problems.`} />
        <ul className="mt-4 space-y-1 text-sm text-slate-600">
          <li>• XP goes to <b>Levels</b> and the level roles are given straight away. Balances go to the <b>Rewards wallet</b>.</li>
          <li>• Uploading the same file again changes nothing: the numbers are set, not added.</li>
          <li>• Invites a recruiter made before the bot go in <b>Recruitment → Recruiters &amp; codes → Import</b> (column “Uses so far”).</li>
        </ul>
      </Card>
    </div>
  );
}
