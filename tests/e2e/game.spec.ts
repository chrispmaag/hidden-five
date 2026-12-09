import { test, expect, type Page, type BrowserContext } from '@playwright/test';

type Hf = {
  state: () => { players: { stand: number[]; name: string }[] } | null;
  view: () => { me: number } | null;
};

/** Read the authoritative stand of seat `player` from the host page's debug hook. */
async function standOf(hostPage: Page, player: number): Promise<number[]> {
  return hostPage.evaluate((p) => (window as unknown as { __hf: Hf }).__hf.state()!.players[p].stand, player);
}

/** The seat this page plays (from its own view). */
async function seatOf(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __hf: Hf }).__hf.view()!.me);
}

/** A strictly ascending, in-range guess that is guaranteed to differ from `stand`. */
function wrongGuess(stand: number[]): number[] {
  const g = [...stand];
  if (g[4] + 5 <= 60) g[4] += 5;
  else if (g[0] - 5 >= 1) g[0] -= 5;
  else g[1] = g[1] + 1 < g[2] ? g[1] + 1 : g[1] - 1;
  return g;
}

const table = (page: Page) => page.getByTestId('table');

async function isOver(page: Page) {
  return (await table(page).getAttribute('data-phase')) === 'over';
}

async function revealIfNeeded(page: Page) {
  if ((await table(page).getAttribute('data-phase')) === 'reveal') {
    await page.locator('[data-testid^="reveal-color-"]:enabled').first().click();
    await expect(table(page)).toHaveAttribute('data-phase', 'clue');
  }
}

/** Wait for my turn, then reveal (if required) and ask a SORT clue with the first pool tile. */
async function playOneTurn(page: Page) {
  await expect(table(page)).toHaveAttribute('data-my-turn', 'true', { timeout: 20_000 });
  if (await isOver(page)) return;
  await revealIfNeeded(page);
  await page.locator('[data-testid^="pool-tile-"]').first().click();
  await page.getByTestId('sort-btn').click();
  await expect(table(page)).toHaveAttribute('data-my-turn', 'false');
}

/** Wait for my turn, then reveal and ask a COMPARE clue against slot 2. */
async function playCompareTurn(page: Page) {
  await expect(table(page)).toHaveAttribute('data-my-turn', 'true', { timeout: 20_000 });
  await revealIfNeeded(page);
  await page.locator('[data-testid^="pool-tile-"]').first().click();
  await page.getByTestId('my-slot-2').click();
  await expect(table(page)).toHaveAttribute('data-my-turn', 'false');
}

async function guess(page: Page, numbers: number[]) {
  await page.getByTestId('guess-open').click();
  for (let i = 0; i < 5; i++) await page.getByTestId(`guess-input-${i}`).fill(String(numbers[i]));
  await page.getByTestId('guess-submit').click();
}

async function setName(page: Page, name: string) {
  await page.getByTestId('name-input').fill(name);
}

// ---------------------------------------------------------------------------
// Solo vs computer
// ---------------------------------------------------------------------------

test.describe('vs computer', () => {
  test('lobby requires a name, and the name is shown next to the board', async ({ page }) => {
    await page.goto('/?seed=7&debug=1');
    await setName(page, '');
    await page.getByTestId('play-ai-easy').click();
    await expect(page.getByTestId('name-error')).toBeVisible();
    await expect(table(page)).toHaveCount(0);

    await setName(page, 'Ada Lovelace');
    await page.getByTestId('play-ai-easy').click();
    await expect(table(page)).toBeVisible();
    await expect(page.getByTestId('my-name')).toHaveText('Ada Lovelace');
    await expect(page.getByTestId('opp-name-1')).toContainText('AI');
  });

  test('turn emphasis, newest pool tile and last remaining option are shown', async ({ page }) => {
    await page.goto('/?seed=7&debug=1');
    await setName(page, 'Tester');
    await page.getByTestId('play-ai-easy').click();
    await expect(table(page)).toHaveAttribute('data-my-turn', 'true', { timeout: 20_000 });
    await expect(page.getByTestId('your-turn-banner')).toBeVisible();
    await expect(page).toHaveTitle(/Your turn/);

    // Reveal: exactly one pool tile is marked newest, and it is the revealed tile.
    await page.locator('[data-testid^="reveal-color-"]:enabled').first().click();
    const newest = page.locator('[data-testid^="pool-tile-"][data-new="true"]');
    await expect(newest).toHaveCount(1);
    const revealed = await page.evaluate(() => {
      const log = (window as unknown as { __hf: { view: () => { log: { type: string; tile?: number }[] } } }).__hf.view().log;
      return log.filter((e) => e.type === 'reveal').at(-1)!.tile!;
    });
    await expect(newest).toHaveAttribute('data-testid', `pool-tile-${revealed}`);

    // Use a different tile for the clue, so the newest tile stays in the pool.
    await page.locator(`[data-testid^="pool-tile-"]:not([data-new="true"])`).first().click();
    await page.getByTestId('sort-btn').click();
    await expect(page.getByTestId('your-turn-banner')).toHaveCount(0);
    await expect(page).not.toHaveTitle(/Your turn/);

    // Cross out every open cell but one in my first slot's color row: that cell becomes the last option.
    const colorRow = await page.evaluate(() => {
      const v = (window as unknown as { __hf: { view: () => { myStandColors: number[] } } }).__hf.view();
      return v.myStandColors[0];
    });
    const row = Array.from({ length: 12 }, (_, k) => colorRow + 1 + 5 * k);
    const open: number[] = [];
    for (const n of row) {
      const cls = (await page.getByTestId(`board-cell-${n}`).getAttribute('class')) ?? '';
      if (!/crossed-/.test(cls)) open.push(n);
    }
    expect(open.length).toBeGreaterThan(1);
    for (const n of open.slice(0, -1)) await page.getByTestId(`board-cell-${n}`).click();
    const last = open.at(-1)!;
    await expect(page.getByTestId(`board-cell-${last}`)).toHaveAttribute('data-last-option', 'true');
    await expect(page.locator('[data-last-option="true"]')).toHaveCount(1);
    // The only remaining option is auto-filled into the note for that color's slot (slot 0).
    await expect(page.getByTestId('note-0')).toHaveValue(String(last));
    await expect(page.getByTestId('note-0')).toHaveAttribute('data-auto', 'true');
    // Un-crossing one cell removes the highlight and the auto-filled note again.
    await page.getByTestId(`board-cell-${open[0]}`).click();
    await expect(page.locator('[data-last-option="true"]')).toHaveCount(0);
    await expect(page.getByTestId('note-0')).toHaveValue('');

    // A number the player typed is never overwritten by auto-fill.
    await page.getByTestId('note-0').fill(String(open[0]));
    await page.getByTestId(`board-cell-${open[0]}`).click();
    await expect(page.getByTestId(`board-cell-${last}`)).toHaveAttribute('data-last-option', 'true');
    await expect(page.getByTestId('note-0')).toHaveValue(String(open[0]));
    await expect(page.getByTestId('note-0')).not.toHaveAttribute('data-auto', 'true');
  });

  test('full game: play turns, then a correct guess wins', async ({ page }) => {
    await page.goto('/?seed=7&debug=1');
    await setName(page, 'Tester');
    await page.getByTestId('play-ai-easy').click();
    await expect(table(page)).toBeVisible();

    // My own numbers must never be rendered on my stand.
    const stand = await standOf(page, 0);
    for (let i = 0; i < 5; i++) {
      await expect(page.getByTestId(`my-slot-${i}`)).not.toContainText(String(stand[i]));
    }

    await playOneTurn(page);
    await playCompareTurn(page);
    await expect(page.getByTestId('log')).toContainText('You');

    // Auto-cross: every opponent stand number is crossed on my board.
    const opp = await standOf(page, 1);
    for (const n of opp) await expect(page.getByTestId(`board-cell-${n}`)).toHaveClass(/crossed-auto/);

    await guess(page, stand);
    await expect(page.getByTestId('game-over')).toContainText('You win!');
    await expect(page.getByTestId('guess-result-text-0')).toHaveText(/Congratulations/);
    await expect(table(page)).toHaveAttribute('data-phase', 'over');
  });

  test('full game: a wrong guess loses, then play again starts a fresh game', async ({ page }) => {
    await page.goto('/?seed=21&debug=1');
    await setName(page, 'Tester');
    await page.getByTestId('play-ai-hard').click();
    await playOneTurn(page);
    const stand = await standOf(page, 0);
    const wrong = wrongGuess(stand);
    await guess(page, wrong);
    await expect(page.getByTestId('game-over')).toContainText('You lose');
    await expect(page.getByTestId('guess-result-0')).toHaveAttribute('data-correct', 'false');
    await expect(page.getByTestId('guess-result-text-0')).toContainText('1 of 5 numbers was wrong');
    const slot = wrong.findIndex((n, i) => n !== stand[i]);
    await expect(page.getByTestId(`guess-guessed-0-${slot}`)).toHaveAttribute('data-n', String(wrong[slot]));
    await expect(page.getByTestId(`guess-actual-0-${slot}`)).toHaveAttribute('data-n', String(stand[slot]));
    await expect(page.getByTestId('guess-wrong-list-0')).toContainText(
      `Slot ${slot + 1}: guessed ${wrong[slot]}, actually ${stand[slot]}`,
    );

    await page.getByTestId('play-again').click();
    await expect(table(page)).toBeVisible();
    await expect(table(page)).not.toHaveAttribute('data-phase', 'over');
    await expect(page.getByTestId('game-over')).toHaveCount(0);
  });

  test('computer plays a whole game on its own turns until someone wins', async ({ page }) => {
    await page.goto('/?seed=3&debug=1');
    await setName(page, 'Tester');
    await page.getByTestId('play-ai-hard').click();
    for (let turn = 0; turn < 40 && !(await isOver(page)); turn++) {
      await expect
        .poll(async () => (await isOver(page)) || (await table(page).getAttribute('data-my-turn')) === 'true', {
          timeout: 20_000,
        })
        .toBe(true);
      if (await isOver(page)) break;
      await playOneTurn(page);
    }
    await expect(page.getByTestId('game-over')).toContainText(/You (win!|lose)/);
  });
});

// ---------------------------------------------------------------------------
// Online tables
// ---------------------------------------------------------------------------

/** Host creates a table and lands in the waiting room; returns the table code. */
async function createTable(host: Page, net: 'broadcast' | 'peer', seed: number, name: string) {
  await host.goto(`/?net=${net}&seed=${seed}&debug=1`);
  await setName(host, name);
  await host.getByTestId('create-table').click();
  const code = (await host.getByTestId('table-code').textContent({ timeout: 30_000 }))!.trim();
  expect(code).toMatch(/^[A-Z0-9]{5}$/);
  await expect(host.getByTestId('share-link')).toContainText(`join=${code}`);
  await expect(host.getByTestId('seat-list')).toContainText(name);
  return code;
}

async function joinTable(guest: Page, code: string, net: 'broadcast' | 'peer', name: string) {
  await guest.goto(`/?join=${code}&net=${net}&debug=1`);
  await setName(guest, name);
  await guest.getByTestId('join-table').click();
  await expect(guest.getByTestId('seat-list')).toContainText(name, { timeout: 30_000 });
}

/** Whichever page currently has the turn. */
async function pageWithTurn(pages: Page[]): Promise<Page> {
  let found: Page | undefined;
  await expect
    .poll(
      async () => {
        for (const p of pages) {
          if ((await table(p).getAttribute('data-my-turn')) === 'true') {
            found = p;
            return true;
          }
        }
        return false;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  return found!;
}

async function seatTable(ctxs: BrowserContext[], net: 'broadcast' | 'peer', names: string[], seed: number) {
  const pages = await Promise.all(ctxs.map((c) => c.newPage()));
  const [host, ...guests] = pages;
  const code = await createTable(host, net, seed, names[0]);
  await expect(host.getByTestId('start-game')).toBeDisabled(); // only the host is seated
  for (let i = 0; i < guests.length; i++) await joinTable(guests[i], code, net, names[i + 1]);

  // Everyone sees every name in the waiting room; only the host can start.
  for (const p of pages) for (const n of names) await expect(p.getByTestId('seat-list')).toContainText(n);
  for (const g of guests) await expect(g.getByTestId('start-game')).toHaveCount(0);
  await host.getByTestId('start-game').click();
  for (const p of pages) await expect(table(p)).toBeVisible({ timeout: 30_000 });

  // Each player's own name is next to their board; every other name is on an opponent panel.
  for (let i = 0; i < pages.length; i++) {
    await expect(pages[i].getByTestId('my-name')).toHaveText(names[i]);
    expect(await seatOf(pages[i])).toBe(i);
    await expect(pages[i].locator('[data-testid^="opp-panel-"]')).toHaveCount(names.length - 1);
    for (let j = 0; j < names.length; j++) {
      if (j !== i) await expect(pages[i].getByTestId(`opp-name-${j}`)).toHaveText(names[j]);
    }
  }
  return Object.assign(pages, { code });
}

test('online 2-player game over BroadcastChannel, start to finish', async ({ browser }) => {
  const ctx = await browser.newContext(); // BroadcastChannel is shared within one context
  const [host, guest] = await seatTable([ctx, ctx], 'broadcast', ['Host', 'Guest'], 11);

  // Each side sees the other's stand but not its own.
  for (const n of await standOf(host, 0)) await expect(guest.getByTestId(`opp-tile-${n}`)).toBeVisible();
  for (const n of await standOf(host, 1)) await expect(host.getByTestId(`opp-tile-${n}`)).toBeVisible();

  for (let i = 0; i < 4; i++) await playOneTurn(await pageWithTurn([host, guest]));

  // The guest guesses correctly (guessing is allowed any time).
  await guess(guest, await standOf(host, 1));
  await expect(guest.getByTestId('game-over')).toContainText('You win!');
  await expect(host.getByTestId('game-over')).toContainText('You lose');
  await expect(host.getByTestId('game-over')).toContainText('Guest');
  await ctx.close();
});

test('online 4-player table: elimination, the game continues, a winner, play again', async ({ browser }) => {
  const ctx = await browser.newContext();
  const names = ['Ana', 'Ben', 'Cleo', 'Dev'];
  const pages = await seatTable([ctx, ctx, ctx, ctx], 'broadcast', names, 42);
  const [host, ben, cleo, dev] = pages;

  // A 5th player is turned away.
  const extra = await ctx.newPage();
  await extra.goto(`/?join=${pages.code}&net=broadcast`);
  await setName(extra, 'Eve');
  await extra.getByTestId('join-table').click();
  await expect(extra.getByText(/full|started/i)).toBeVisible({ timeout: 20_000 });
  await extra.close();

  // Two full rounds of turns.
  for (let i = 0; i < 8; i++) await playOneTurn(await pageWithTurn(pages));
  await expect(host.getByTestId('log')).toContainText('Ben');

  // Ben guesses wrong: he is out, but the game goes on for the other three.
  await guess(ben, wrongGuess(await standOf(host, 1)));
  await expect(ben.getByTestId('eliminated-banner')).toBeVisible();
  await expect(ben.getByTestId('guess-open')).toHaveCount(0);
  for (const p of [host, cleo, dev]) await expect(table(p)).not.toHaveAttribute('data-phase', 'over');
  await expect(host.getByTestId('opp-panel-1')).toContainText(/out/i);

  // Play continues without Ben getting turns.
  for (let i = 0; i < 3; i++) {
    const p = await pageWithTurn(pages);
    expect(p).not.toBe(ben);
    await playOneTurn(p);
  }

  // Cleo names her five correctly and wins.
  await guess(cleo, await standOf(host, 2));
  await expect(cleo.getByTestId('game-over')).toContainText('You win!');
  for (const p of [host, ben, dev]) {
    await expect(p.getByTestId('game-over')).toContainText('You lose');
    await expect(p.getByTestId('game-over')).toContainText('Cleo');
  }

  // Only the host can start a new game; everyone gets it.
  for (const g of [ben, cleo, dev]) await expect(g.getByTestId('play-again')).toHaveCount(0);
  await host.getByTestId('play-again').click();
  for (const p of pages) {
    await expect(p.getByTestId('game-over')).toHaveCount(0, { timeout: 20_000 });
    await expect(table(p)).not.toHaveAttribute('data-phase', 'over');
    await expect(p.getByTestId('eliminated-banner')).toHaveCount(0);
  }
  await ctx.close();
});

test('online 3-player table plays to the end', async ({ browser }) => {
  const ctx = await browser.newContext();
  const pages = await seatTable([ctx, ctx, ctx], 'broadcast', ['Host', 'Kai', 'Lu'], 9);
  const [host] = pages;
  for (let i = 0; i < 6; i++) await playOneTurn(await pageWithTurn(pages));
  // Host guesses correctly.
  await guess(host, await standOf(host, 0));
  await expect(host.getByTestId('game-over')).toContainText('You win!');
  for (const p of pages.slice(1)) await expect(p.getByTestId('game-over')).toContainText('You lose');
  await ctx.close();
});

test('@network online 3-player game over PeerJS', async ({ browser }) => {
  test.skip(!process.env.HF_NETWORK, 'set HF_NETWORK=1 to run against the public PeerJS server');
  const ctxs = [await browser.newContext(), await browser.newContext(), await browser.newContext()];
  const pages = await seatTable(ctxs, 'peer', ['Host', 'Guest A', 'Guest B'], 5);
  for (let i = 0; i < 3; i++) await playOneTurn(await pageWithTurn(pages));
  const [host, a] = pages;
  await guess(a, await standOf(host, 1));
  await expect(a.getByTestId('game-over')).toContainText('You win!');
  await expect(host.getByTestId('game-over')).toContainText('You lose');
  for (const c of ctxs) await c.close();
});
