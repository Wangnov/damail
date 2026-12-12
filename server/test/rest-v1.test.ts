import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { setup, type Env } from './helpers.js';

let env: Env;
let webDist: string;
let workKey: Env['apiKey'];
let memberKey: Env['apiKey'];
let foreignKey: Env['apiKey'];
let memberMail: Env['messages']['work'];
let archive: string;
let copies: Env['messages']['work'][];
let singles: Env['messages']['work'][];
const attachment = { index: 0, filename: 'memo.txt', contentType: 'text/plain', size: 4, cid: null, inline: false };

function request(route: string, key = env.apiKey) {
  return fetch(env.base + '/api/v1' + route, { headers: { authorization: `Bearer ${key.value}` } });
}

async function get(route: string, key?: Env['apiKey']) {
  const res = await request(route, key);
  assert.equal(res.status, 200);
  return res.json();
}

before(async () => {
  webDist = await mkdtemp(path.join(tmpdir(), 'damail-spa-'));
  await writeFile(path.join(webDist, 'index.html'), '<title>DaMail</title>');
  env = await setup({ WEB_DIST: webDist });
  const { db, schema, accounts, messages } = env;
  const { generateApiKey, sha256 } = await import('../src/lib/crypto.js');
  async function readKey(userId: number, accountIds?: number[]) {
    const value = generateApiKey();
    const [row] = await db.insert(schema.apiKeys).values({
      userId, name: 'test', prefix: value.slice(0, 10), keyHash: sha256(value), scopes: ['read'], accountIds,
    }).returning();
    return { value, row };
  }
  const userId = env.users.bob.id;
  workKey = await readKey(env.users.alice.id, [accounts.work.id]);
  memberKey = await readKey(userId);
  foreignKey = await readKey(userId, [accounts.work.id]);

  const [allMail] = await db.insert(schema.folders).values({ accountId: accounts.work.id, path: 'All Mail', name: 'All Mail' }).returning();
  archive = allMail.path;
  await db.update(schema.folders).set({ path: 'Private/INBOX' }).where(eq(schema.folders.id, messages.home.folderId));
  await db.update(schema.messages).set({ fromAddress: 'private@local.test' }).where(eq(schema.messages.id, messages.home.id));

  const shared = { subject: 'paging shared', threadId: 'shared', messageId: '<shared@local.test>', fromAddress: 'member@corp.example', uid: 2 };
  const day = (n: number) => new Date(Date.UTC(2024, 0, n));
  copies = await db.insert(schema.messages).values([
    { ...shared, accountId: accounts.work.id, folderId: messages.work.folderId, date: day(5), seen: true, textBody: 'work copy' },
    { ...shared, accountId: accounts.work.id, folderId: allMail.id, date: day(2), seen: true },
    { ...shared, accountId: accounts.home.id, folderId: messages.home.folderId, date: day(1), flagged: true },
  ]).returning();
  // 两个用户的邮件有相同的去重键，成员的副本更新，正文和附件也不同。
  const email = 'bob@local.test';
  const [mailbox] = await db.insert(schema.accounts).values({
    userId, name: '个人', email, username: email, imapHost: 'mail.example.com', secretEnc: 'x', enabled: false,
  }).returning();
  const [folder] = await db.insert(schema.folders).values({ accountId: mailbox.id, path: 'INBOX', name: 'INBOX' }).returning();
  [memberMail] = await db.insert(schema.messages).values([
    { ...shared, accountId: mailbox.id, folderId: folder.id, date: day(6), seen: true, textBody: 'member copy', attachments: [attachment], hasAttachments: true },
    { accountId: mailbox.id, folderId: folder.id, uid: 1, threadId: 'team', date: day(1), fromAddress: 'team@local.test' },
  ]).returning();
  await db.insert(schema.contactAliases).values({ userId, address: shared.fromAddress, alias: '项目组' });
  await db.insert(schema.ignoredSenders).values({ userId, pattern: shared.fromAddress });
  singles = await db.insert(schema.messages).values([4, 4, 3].map((n, i) => ({
    subject: `paging ${i}`, accountId: accounts.work.id, folderId: allMail.id, threadId: `single-${i}`, uid: i + 3, date: day(n),
  }))).returning();
  // 最新副本的 AI 判断不能覆盖另一份副本的规则结果。
  await db.insert(schema.settings).values({ key: 'security', value: { mode: 'ai' } });
  await db.insert(schema.messageSecurity).values({ messageId: copies[2].id, verdict: 'dangerous', score: 90, signals: [], version: 'test' });
  await db.insert(schema.messageInsights).values({
    messageId: copies[0].id, category: 'work', priority: 'high', summary: '', model: 'test',
    phishing: { verdict: 'safe', score: 0, reasons: [] },
    extracted: { codes: [], amounts: [], dueDate: null, trackingNumbers: [], actionItems: [] },
  });
  await db.insert(schema.messages).values(Array.from({ length: 201 }, (_, i) => ({
    subject: 'preview', accountId: accounts.work.id, folderId: allMail.id, threadId: 'preview', uid: 10 + i, date: day(1),
    textBody: 'cached preview', attachments: [attachment], truncated: true,
  })));
});

after(async () => {
  await env.close();
  await rm(webDist, { recursive: true });
});

test('/me returns the scopes and mailbox range of the current key', async () => {
  const { work, home } = env.accounts;
  assert.deepEqual(await get('/me'), {
    kind: 'apiKey', role: 'admin', scopes: ['read', 'draft', 'send'], accountIds: [work.id, home.id], allAccounts: true, keyId: env.apiKey.row.id,
  });
  assert.deepEqual(await get('/me', workKey), {
    kind: 'apiKey', role: 'admin', scopes: ['read'], accountIds: [work.id], allAccounts: false, keyId: workKey.row.id,
  });
  assert.deepEqual(await get('/me', memberKey), {
    kind: 'apiKey', role: 'member', scopes: ['read'], accountIds: [memberMail.accountId], allAccounts: true, keyId: memberKey.row.id,
  });
  assert.deepEqual(await get('/me', foreignKey), {
    kind: 'apiKey', role: 'member', scopes: ['read'], accountIds: [], allAccounts: false, keyId: foreignKey.row.id,
  });
});

test('the SPA is served for web pages and unknown API routes return JSON 404', async () => {
  assert.match((await fetch(env.base + '/inbox')).headers.get('content-type')!, /text\/html/);
  const res = await request('/nope');
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type')!, /application\/json/);
  assert.deepEqual(await res.json(), { error: 'not found' });
});

test('/accounts exposes the configured sync window', async () => {
  const accounts = await get('/accounts', workKey);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].syncSinceDays, 90);
});

test('mailbox lists and message IDs are private even for an administrator', async () => {
  const ids = async (key: Env['apiKey']) => (await get('/accounts', key)).map((a: { id: number }) => a.id);
  assert.deepEqual(await ids(env.apiKey), [env.accounts.work.id, env.accounts.home.id]);
  assert.deepEqual(await ids(memberKey), [memberMail.accountId]);
  assert.deepEqual(await ids(foreignKey), []);
  assert.equal((await request('/messages/' + memberMail.id)).status, 404);
  assert.equal((await request('/messages/' + copies[0].id, memberKey)).status, 404);
  assert.equal((await request('/messages/' + copies[0].id, foreignKey)).status, 404);
});

test('identical messages across users never share copies, flags, risk or previews', async () => {
  const url = '/messages?q=subject:shared&dedupe=1&include=text,attachments';
  const admin = await get(url);
  assert.equal(admin.items.length, 1);
  const [work] = admin.items;
  assert.equal(work.id, copies[0].id);
  assert.equal(work.text, 'work copy');
  assert.deepEqual(work.attachments, []);
  assert.deepEqual(work.copies.map((m: { id: number }) => m.id), [copies[1].id, copies[2].id]);
  const member = await get(url, memberKey);
  assert.equal(member.items.length, 1);
  const [own] = member.items;
  assert.equal(own.id, memberMail.id);
  assert.equal(own.accountId, memberMail.accountId);
  assert.equal(own.text, 'member copy');
  assert.deepEqual(own.attachments, [attachment]);
  assert.deepEqual(own.copies, []);
  assert.equal(own.seen, true);
  assert.equal(own.flagged, false);
  assert.ok(!('risk' in own));
  assert.deepEqual(await get(url, foreignKey), { items: [], nextCursor: null });
  assert.deepEqual(await get(url + '&account=' + memberMail.accountId), { items: [], nextCursor: null });
  assert.deepEqual(await get(url + '&folder=' + copies[0].folderId, memberKey), { items: [], nextCursor: null });
});

const paging = '/messages?q=subject:paging&dedupe=1&limit=2';

test('dedupe paginates groups once, including ties across a page boundary', async () => {
  const first = await get(paging);
  assert.ok(first.nextCursor);
  assert.deepEqual(first.items.map((m: { id: number }) => m.id), [copies[0].id, singles[1].id]);
  const shared = first.items[0];
  assert.deepEqual(shared.copies, [
    { id: copies[1].id, accountId: env.accounts.work.id, folder: archive },
    { id: copies[2].id, accountId: env.accounts.home.id, folder: 'Private/INBOX' },
  ]);
  assert.equal(shared.seen, false);
  assert.equal(shared.flagged, true);
  assert.deepEqual(first.items[1].copies, []);
  const second = await get(paging + '&cursor=' + first.nextCursor);
  assert.deepEqual(second.items.map((m: { id: number }) => m.id), [singles[0].id, singles[2].id]);
  assert.equal(second.nextCursor, null);
});

test('copies, flags and risk only reflect mailboxes visible to the key', async () => {
  const page = await get(paging, workKey);
  const serialized = JSON.stringify(page);
  assert.ok(!serialized.includes(`"accountId":${env.accounts.home.id},`));
  assert.ok(!serialized.includes(env.accounts.home.email));
  assert.ok(!serialized.includes('Private/INBOX'));
  assert.deepEqual(page.items[0].copies, [{ id: copies[1].id, accountId: env.accounts.work.id, folder: archive }]);
  assert.equal(page.items[0].seen, true);
  assert.equal(page.items[0].flagged, false);
  assert.equal(page.items[0].priority, 'high');
  assert.ok(!('risk' in page.items[0]));
});

test('a dangerous copy marks the representative and lowers its priority', async () => {
  const page = await get(paging);
  assert.equal(page.items[0].risk, 'dangerous');
  assert.equal(page.items[0].priority, 'normal');
  const flat = await get('/messages?q=subject:shared&dedupe=true');
  assert.equal(flat.items.length, 3);
  assert.equal(flat.items[2].risk, 'dangerous');
  assert.ok(!('copies' in flat.items[0]));
});

test('include returns only requested cached fields and caps pages with text at 50', async () => {
  const url = '/messages?q=subject:preview';
  for (const suffix of ['', '&limit=500&include=,unknown']) {
    const { items } = await get(url + suffix);
    assert.equal(items.length, 200);
    for (const field of ['attachments', 'text', 'truncated']) assert.ok(!(field in items[0]));
  }
  const meta = await get(url + '&include=attachments,unknown');
  assert.equal(meta.items.length, 200);
  assert.deepEqual(meta.items[0].attachments, [attachment]);
  assert.ok(!('text' in meta.items[0]));
  assert.equal(meta.items[0].truncated, true);
  assert.equal((await get(url + '&include=text&limit=500')).items.length, 50);
  const preview = await get(url + '&dedupe=1&include=text,attachments');
  assert.equal(preview.items.length, 50);
  assert.equal(preview.items[0].text, 'cached preview');
  assert.deepEqual(preview.items[0].attachments, [attachment]);
  assert.equal(preview.items[0].truncated, true);
});

test('contacts retain autocomplete and paginate only visible addresses', async () => {
  const q = 'private';
  assert.deepEqual(await get('/contacts?q=' + q), [{ address: 'private@local.test' }]);
  assert.deepEqual(await get('/contacts?q=' + q, workKey), []);
  assert.deepEqual(await get('/contacts?page=1&q=' + q, workKey), { total: 0, items: [] });
  const page = await get('/contacts?page=1&sort=recent&people=1&q=' + q);
  assert.equal(page.total, 1);
  assert.equal(page.items[0].address, 'private@local.test');
  assert.equal(page.items[0].received, 1);
  assert.equal(page.items[0].ignored, false);
});

test('contact suggestions, aliases and ignored senders belong to the current user', async () => {
  assert.deepEqual(await get('/contacts?q=team'), []);
  assert.deepEqual(await get('/contacts?q=team', memberKey), [{ address: 'team@local.test' }]);
  assert.deepEqual(await get('/contacts?q=private', memberKey), []);
  assert.deepEqual(await get('/contacts?q=member'), [{ address: 'member@corp.example' }]);
  assert.deepEqual(await get('/contacts?q=member', memberKey), [{ address: 'member@corp.example', alias: '项目组' }]);
  const addresses = async (key: Env['apiKey']) => (await get('/contacts?page=1', key)).items.map((c: { address: string }) => c.address).sort();
  assert.deepEqual(await addresses(env.apiKey), ['member@corp.example', 'private@local.test', env.messages.work.fromAddress].sort());
  assert.deepEqual(await addresses(memberKey), ['member@corp.example', 'team@local.test']);
  assert.deepEqual(await get('/contacts?page=1&ignored=1'), { total: 0, items: [] });
  const ignored = await get('/contacts?page=1&ignored=1', memberKey);
  assert.equal(ignored.total, 1);
  assert.equal(ignored.items[0].alias, '项目组');
  assert.deepEqual(await get('/contacts?q=member', foreignKey), []);
  assert.deepEqual(await get('/contacts?page=1', foreignKey), { total: 0, items: [] });
});

test('invalid and unsafe cursor ids return the first page for messages and threads', async () => {
  for (const url of [paging, '/messages?q=subject:paging&limit=2', '/threads?q=subject:paging&limit=2']) {
    const first = await get(url);
    for (const id of ['abc', '1.5', String(Number.MAX_SAFE_INTEGER + 1)]) {
      const cursor = Buffer.from('2024-01-01|' + id).toString('base64url');
      assert.deepEqual(await get(url + '&cursor=' + cursor), first);
    }
  }
});
