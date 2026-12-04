import { test, expect, pair } from './fixtures.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// After a crash, Restore lists the Claude Code conversations that stopped and
// reopens the ones picked, each in its own window and directory. The host's
// HOME is the test dir, so a fake ~/.claude there is all Claude Code state it sees.
const ids = { deploy: '0e12d597-54fb-4759-85d3-66f8ea6d224f', fifa: '1f23e6a8-65ac-4860-96e4-77f9fb7e335a', old: '2a34f7b9-76bd-4971-a7f5-88a0ac8f446b' };

function fakeConversations(host) {
  const work = join(host.dir, 'projeto');
  mkdirSync(work);
  mkdirSync(join(host.dir, '.claude', 'projects', '-projeto'), { recursive: true });
  const write = (id, at, ...lines) =>
    writeFileSync(join(host.dir, '.claude', 'projects', '-projeto', `${id}.jsonl`), [`{"type":"user","cwd":"${work}","timestamp":"${at.toISOString()}"}`, ...lines].join('\n') + '\n');
  const now = new Date();
  write(ids.deploy, now, '{"type":"custom-title","customTitle":"deploy-da-semana"}');
  // Never /renamed: named by the title Claude Code gave it, not by its id.
  write(ids.fifa, now, '{"type":"ai-title","aiTitle":"Crashes no FIFA"}', '{"type":"last-prompt","lastPrompt":"ve o log do jogo"}');
  // Stopped 5 hours ago: offered, but not ticked, so it only comes back if asked for.
  write(ids.old, new Date(now - 5 * 3600e3), '{"type":"custom-title","customTitle":"coisa-velha"}');
  return work;
}

test('Restore reopens only the conversations picked', async ({ page, host }) => {
  const work = fakeConversations(host);
  await pair(page, host);

  await page.getByRole('button', { name: 'Restore' }).click();
  const dialog = page.getByRole('dialog', { name: 'Restore' });
  await expect(dialog.getByText('ve o log do jogo')).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Crashes no FIFA' })).toBeChecked(); // anchor for the next line
  await expect(dialog.getByRole('checkbox', { name: 'coisa-velha' })).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: 'deploy-da-semana' }).uncheck();
  await dialog.getByRole('button', { name: 'Reopen 1' }).click();

  await expect(page.locator('#status')).toContainText('Reopened 1: Crashes no FIFA');
  await expect(page.locator('#tab-list .name', { hasText: 'Crashes no FIFA' })).toBeVisible();
  const w = host.windows().find((x) => x.name === 'Crashes no FIFA');
  expect(host.tmux('display-message', '-p', '-t', w.id, '#{pane_current_path}').trim()).toBe(work);
  expect(host.windows().filter((x) => x.name === 'deploy-da-semana' || x.name === 'coisa-velha')).toHaveLength(0); // the ones left out

  // Next time only the one left behind is offered: the other was just reopened.
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'deploy-da-semana' })).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(host.windows().filter((x) => x.name === 'deploy-da-semana')).toHaveLength(0); // Cancel reopens nothing
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

  test('in the drawer, a sheet that fits, Reopen under the thumb', async ({ page, host }) => {
    fakeConversations(host);
    await pair(page, host);

    await page.getByRole('button', { name: 'Agents' }).tap();
    const button = page.getByRole('button', { name: 'Restore' });
    const box = await button.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44); // thumb-sized
    await button.tap();
    const dialog = page.getByRole('dialog', { name: 'Restore' });
    await dialog.getByRole('checkbox', { name: 'deploy-da-semana' }).tap();
    const go = dialog.getByRole('button', { name: 'Reopen 1' });
    const at = await go.boundingBox();
    expect(at.y + at.height).toBeLessThanOrEqual(780);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await go.tap();
    await expect(page.locator('#status')).toContainText('Reopened 1: Crashes no FIFA');
    expect(host.windows().map((x) => x.name)).toContain('Crashes no FIFA');
  });
});

test.describe('with -restore-command ""', () => {
  test.use({ hostArgs: ['-restore-command', ''] });

  test('Restore hides itself, with no JSON error', async ({ page, host }) => {
    await pair(page, host);
    await expect(page.locator('#tab-list .name').first()).toBeVisible(); // anchor: the app is up and talking to the host
    const button = page.getByRole('button', { name: 'Restore' });
    await button.click();
    await expect(page.locator('#restore')).toBeHidden();
    await expect(page.locator('#status')).not.toContainText('JSON');
  });
});

// Every 30 min the host freezes the layout into state/snapshots.json. Days
// later, "As it was 3 days ago" reopens what of it is not open now: folders,
// names, pins and directories, Claude Code conversations through the restore
// command. The point here comes from an older tmux (another `session`), as
// after a reboot. echo stands for claude: only running it prints the flags unquoted.
test.describe('with a snapshot from before a reboot', () => {
  test.use({ hostArgs: ['-restore-command', 'echo ran'] });

  test('Restore goes back to the layout of a snapshot', async ({ page, host }) => {
    const work = fakeConversations(host);
    const file = join(host.dir, 'state', 'snapshots.json');
    await expect.poll(() => existsSync(file)).toBe(true); // the host's first tick, which a write of ours must not race
    const taken = new Date(Date.now() - 3 * 86400e3);
    const api = 'proj\x1fapi';
    const point = {
      id: Math.floor(taken / 1000), taken: taken.toISOString(), session: 'before-the-reboot',
      folders: ['proj', api, 'vazia'],
      tabs: [{ name: 'logs', folder: api, pinned: true, dir: work }, { name: 'deploy', folder: 'proj', dir: work, conv: ids.deploy, flags: ['--model', 'opus'] }],
    };
    writeFileSync(file, JSON.stringify([...JSON.parse(readFileSync(file, 'utf8')), point]));
    await pair(page, host);

    await page.getByRole('button', { name: 'Restore' }).click();
    const dialog = page.getByRole('dialog', { name: 'Restore' });
    const when = dialog.getByLabel('When');
    const option = when.locator('option', { hasText: /^As it was 3 days ago .* · 2 to reopen$/ });
    await when.selectOption({ label: await option.textContent() });
    await expect(dialog.getByRole('checkbox', { name: 'logs' })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'deploy' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Reopen 2' }).click();

    await expect(page.locator('#status')).toContainText('Reopened 2: logs, deploy');
    await expect(page.locator('#tab-list .name', { hasText: 'logs' })).toBeVisible();
    const of = (name) => host.windows().find((x) => x.name === name).id;
    const show = (name) => host.tmux('display-message', '-p', '-t', of(name), '#{@remotty-folder}|#{@remotty-pinned}|#{pane_current_path}').trim();
    await expect.poll(() => show('logs')).toBe(`${api}|1|${work}`);
    await expect.poll(() => show('deploy')).toBe(`proj||${work}`);
    await expect.poll(() => host.capture(of('deploy'))).toContain(`ran ${ids.deploy} --model opus`);
    expect(host.tmux('show-options', '-v', '-t', '=main:', '@remotty-folders').trim().split('\n')).toEqual(['proj', api, 'vazia']);

    // Nothing of the point is missing now: it is not offered, and nothing opens twice.
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(dialog.getByRole('checkbox', { name: 'Crashes no FIFA' })).toBeVisible(); // anchor: the picker is open
    await expect(page.locator('#restore-when-row')).toBeHidden();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(host.windows().filter((x) => x.name === 'logs' || x.name === 'deploy')).toHaveLength(2);
  });
});
