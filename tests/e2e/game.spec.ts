import { test, expect, type Page } from '@playwright/test';

/** Read the authoritative stand of `player` from the host page's debug hook. */
async function standOf(hostPage: Page, player: 0 | 1): Promise<number[]> {
  return hostPage.evaluate((p) => {
    const hf = (window as unknown as { __hf: { state: () => { players: { stand: number[] }[] } } }).__hf;
    return hf.state().players[p].stand;
  }, player);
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

/** Wait for my turn, then reveal (if required) and ask a SORT clue with the first pool tile. */
async function playOneTurn(page: Page) {
  await expect(table(page)).toHaveAttribute('data-my-turn', 'true', { timeout: 20_000 });
  if (await isOver(page)) return;
  if ((await table(page).getAttribute('data-phase')) === 'reveal') {
    await page.locator('[data-testid^="reveal-color-"]:enabled').first().click();
    await expect(table(page)).toHaveAttribute('data-phase', 'clue');
  }
  await page.locator('[data-testid^="pool-tile-"]').first().click();
  await page.getByTestId('sort-btn').click();
  await expect(table(page)).toHaveAttribute('data-my-turn', 'false');
}

/** Wait for my turn, then reveal and ask a COMPARE clue against slot 2. */
async function playCompareTurn(page: Page) {
  await expect(table(page)).toHaveAttribute('data-my-turn', 'true', { timeout: 20_000 });
  if ((await table(page).getAttribute('data-phase')) === 'reveal') {
    await page.locator('[data-testid^="reveal-color-"]:enabled').first().click();
    await expect(table(page)).toHaveAttribute('data-phase', 'clue');
  }
  await page.locator('[data-testid^="pool-tile-"]').first().click();
  await page.getByTestId('my-slot-2').click();
  await expect(table(page)).toHaveAttribute('data-my-turn', 'false');
}

async function guess(page: Page, numbers: number[]) {
  await page.getByTestId('guess-open').click();
  for (let i = 0; i < 5; i++) await page.getByTestId(`guess-input-${i}`).fill(String(numbers[i]));
  await page.getByTestId('guess-submit').click();
}

test.describe('vs computer', () => {
  test('full game: play turns, then a correct guess wins', async ({ page }) => {
    await page.goto('/?seed=7&debug=1');
    await page.getByTestId('name-input').fill('Tester');
    await page.getByTestId('play-ai-easy').click();
    await expect(table(page)).toBeVisible();

    // My own numbers must never be rendered on my stand.
    const stand = await standOf(page, 0);
    for (let i = 0; i < 5; i++) {
      await expect(page.getByTestId(`my-slot-${i}`)).not.toContainText(String(stand[i]));
    }

    await playOneTurn(page);
    await playCompareTurn(page);
    await expect(page.getByTestId('log')).not.toBeEmpty();

    // Auto-cross: every opponent stand number is crossed on my board.
    const opp = await standOf(page, 1);
    for (const n of opp) await expect(page.getByTestId(`board-cell-${n}`)).toHaveClass(/crossed-auto/);

    await guess(page, stand);
    await expect(page.getByTestId('game-over')).toContainText('You win!');
    await expect(table(page)).toHaveAttribute('data-phase', 'over');
  });

  test('full game: a wrong guess loses, then play again starts a fresh game', async ({ page }) => {
    await page.goto('/?seed=21&debug=1');
    await page.getByTestId('play-ai-hard').click();
    await playOneTurn(page);
    const stand = await standOf(page, 0);
    await guess(page, wrongGuess(stand));
    await expect(page.getByTestId('game-over')).toContainText('You lose');

    await page.getByTestId('play-again').click();
    await expect(table(page)).toBeVisible();
    await expect(table(page)).not.toHaveAttribute('data-phase', 'over');
    await expect(page.getByTestId('game-over')).toHaveCount(0);
  });

  test('computer plays a whole game on its own turns until someone wins', async ({ page }) => {
    // Keep playing sort clues; the hard AI eventually deduces its stand and guesses.
    await page.goto('/?seed=3&debug=1');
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

async function openTable(browserPage: Page, hostPage: Page, net: 'broadcast' | 'peer', seed: number) {
  await hostPage.goto(`/?net=${net}&seed=${seed}&debug=1`);
  await hostPage.getByTestId('name-input').fill('Host');
  await hostPage.getByTestId('create-table').click();
  const code = (await hostPage.getByTestId('table-code').textContent({ timeout: 30_000 }))!.trim();
  expect(code).toMatch(/^[A-Z0-9]{5}$/);
  await expect(hostPage.getByTestId('share-link')).toContainText(`join=${code}`);

  await browserPage.goto(`/?join=${code}&net=${net}`);
  await browserPage.getByTestId('name-input').fill('Guest');
  await browserPage.getByTestId('join-table').click();
  await expect(table(hostPage)).toBeVisible({ timeout: 30_000 });
  await expect(table(browserPage)).toBeVisible({ timeout: 30_000 });
}

async function playOnlineGame(host: Page, guest: Page) {
  // Names travel across the connection.
  await expect(host.getByTestId('opp-stand')).toBeVisible();

  // Each side sees the other's stand but not its own.
  const hostStand = await standOf(host, 0);
  const guestStand = await standOf(host, 1);
  for (const n of hostStand) await expect(guest.getByTestId(`opp-tile-${n}`)).toBeVisible();
  for (const n of guestStand) await expect(host.getByTestId(`opp-tile-${n}`)).toBeVisible();

  // Two full rounds: whoever's turn it is plays.
  for (let i = 0; i < 4; i++) {
    const hostTurn = (await table(host).getAttribute('data-my-turn')) === 'true';
    await playOneTurn(hostTurn ? host : guest);
  }

  // The guest guesses correctly on the host's turn (guessing is allowed any time).
  await guess(guest, guestStand);
  await expect(guest.getByTestId('game-over')).toContainText('You win!');
  await expect(host.getByTestId('game-over')).toContainText('You lose');
}

test('online 2-player game over BroadcastChannel, start to finish', async ({ browser }) => {
  const ctx = await browser.newContext(); // BroadcastChannel is shared within one context
  const host = await ctx.newPage();
  const guest = await ctx.newPage();
  await openTable(guest, host, 'broadcast', 11);
  await playOnlineGame(host, guest);
  await ctx.close();
});

test('@network online 2-player game over PeerJS', async ({ browser }) => {
  test.skip(!process.env.HF_NETWORK, 'set HF_NETWORK=1 to run against the public PeerJS server');
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  await openTable(guest, host, 'peer', 5);
  await playOnlineGame(host, guest);
  await hostCtx.close();
  await guestCtx.close();
});
