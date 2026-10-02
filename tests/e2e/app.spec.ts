// The app in real Chrome (with WebGL), against the Vite dev server.
import { expect, test, type Page } from '@playwright/test';

type Store = { getState(): Record<string, unknown> & { setPin(i: number): void; setHover(i: number): void; data: { name: string; contacts: { kind: string }[] }[]; name: string } };
const state = (page: Page) => page.evaluate(() => (window as unknown as { __nfb: { store: Store } }).__nfb.store.getState());

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
});

/** Model settings (symmetry, sheet) fold away in the Piece and Decorate steps. */
async function settings(page: Page) {
  const d = page.locator('#modelSettings');
  if (await d.count() && !(await d.getAttribute('open'))) await d.locator('summary').click();
}

async function open(page: Page, name: string) {
  await page.goto(`/#${name}`);
  await expect(page.locator('.item[aria-current="true"]')).toContainText(name);
}

test('loads every polyhedron without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await open(page, 'sC-5.1');
  await expect(page.locator('.list .item')).toHaveCount(148);
  expect(errors).toEqual([]);
});

test('the open polyhedron is named in the side panel and the tab, and stays in view in the list', async ({ page }) => {
  await open(page, 'gD-30.1');
  await page.reload();
  await expect(page.locator('#polyName')).toHaveText('gD-30.1');
  await expect(page).toHaveTitle(/^gD-30\.1 · Noble Face Bench$/);
  await expect(page.locator('.item[aria-current="true"]')).toBeInViewport();
});

test('crossing filter narrows the list', async ({ page }) => {
  await open(page, 'sC-5.1');
  await page.fill('#xmax', '5');
  const names = await page.locator('.list .item > span:not(.xc)').allInnerTexts();
  expect(names.map(n => n.split(/\s/)[0])).toEqual(expect.arrayContaining(['sC-5.1', 'I-2']));
  expect(names.join(' ')).not.toContain('ID-1');
});

test('piece checks update in place without moving the controls', async ({ page }) => {
  await open(page, 'sC-5.1');
  await page.click('#s3');
  const status = page.locator('.canvas-wrap #pieceStatus');
  await expect(status).toContainText('One piece');
  await expect(status).toContainText('No collisions');
  await page.click('#nav-pinch-0');
  const card = page.locator('#editorCard');
  await expect(card).toBeInViewport();
  const before = await card.boundingBox();
  await page.locator('#reach-0-0').fill('0.6');
  await expect(status).toContainText('No collisions');
  expect(await card.boundingBox()).toEqual(before);
});

test('the editor shows only the selected object, and hovering does not replace it', async ({ page }) => {
  await open(page, 'sC-5.1');
  await page.click('#s3');
  // nothing selected: a list of everything editable, and no controls
  await expect(page.locator('#nav-piece')).toBeVisible();
  await expect(page.locator('#reach-0-0')).toHaveCount(0);
  const s = await state(page), p = s.data.find(q => q.name === s.name)!;
  const [a, b] = p.contacts.flatMap((c, i) => (c.kind === 'cross' ? [i] : []));
  await page.click(`#nav-line-${a}`);
  await expect(page.locator('#editorCard h2')).toContainText(`line ${a + 1}`);
  await expect(page.locator('#selBody .slotctl')).toBeVisible();
  await expect(page.locator('#fill-filled')).toHaveCount(0);
  await page.evaluate(b => (window as unknown as { __nfb: { store: Store } }).__nfb.store.getState().setHover(b), b);
  await expect(page.locator('#selBody .slotctl')).toBeVisible();
  await expect(page.locator('#editorCard h2')).toContainText(`line ${a + 1}`);
  await page.click('#deselect');
  await expect(page.locator('#nav-piece')).toBeVisible();
});

test('every editable object can be selected from the list and from the canvas', async ({ page }) => {
  for (const name of ['sC-5.1', 'C-1', 'sD-8.1']) {
    await open(page, name);
    await page.click('#s3');
    const ids = await page.locator('.objlist .chipbtn').evaluateAll(els => els.map(e => e.id));
    expect(ids).toContain('nav-piece');
    for (const id of ids) {
      await page.click(`#${id}`);
      await expect(page.locator('#editorCard .editor, #editorCard .edge, #editorCard .slotctl, #editorCard #selBody').first()).toBeVisible();
      await page.click('#deselect');
    }
  }
  // the canvas: a click on the piece selects it, a click on empty space clears the selection
  await open(page, 'C-1');
  await page.click('#s3');
  const box = (await page.locator('#face').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.locator('#editorCard h2')).toHaveText('Whole piece');
  await expect(page.locator('#clear')).toBeVisible();
  await page.mouse.click(box.x + 15, box.y + 15);
  await expect(page.locator('#nav-piece')).toBeVisible();
});

test('solid 3D view draws the pieces', async ({ page }) => {
  await open(page, 'sC-6.1');
  await page.click('#solidBtn');
  await expect(page.locator('.solidnote')).toContainText('24 identical pieces');
  await page.waitForTimeout(500);
  // count distinct colours in the WebGL canvas: a blank render has one or two
  const colours = await page.evaluate(() => {
    const src = document.querySelector('#solid canvas') as HTMLCanvasElement;
    const c = document.createElement('canvas'); c.width = 120; c.height = 90;
    const g = c.getContext('2d')!; g.drawImage(src, 0, 0, 120, 90);
    const d = g.getImageData(0, 0, 120, 90).data, seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3);
    return seen.size;
  });
  expect(colours).toBeGreaterThan(40);
  await page.click('#solidBtn');
  await expect(page.locator('#face')).toBeVisible();
});

test('choosing fingers for an edge type cuts fingers and updates the checks', async ({ page }) => {
  await open(page, 'C-1');
  await page.click('#s3');
  await settings(page);
  await page.click('#exact-middle');   // C-1 opens solved (inside face exact); centre the sheet to get edge overlap
  const status = page.locator('#pieceStatus');
  await expect(status).toContainText('Sharp edges overlap');
  await page.locator('.objrow', { hasText: 'Edges' }).locator('.chipbtn').first().click();
  await page.locator('.edge').first().getByRole('button', { name: 'Fingers' }).click();
  await expect(status).not.toContainText('Sharp edges overlap');
  await expect(status).toContainText('One piece');
  await expect(page.locator('.edge').first()).toContainText('Even count');
});

test('relief: switching it on adds a lower handle on the bridge slider', async ({ page }) => {
  await open(page, 'sC-5.1');
  await page.click('#s3');
  await expect(page.locator('#pieceStatus')).toContainText('No collisions');
  await page.click('#nav-pinch-0');
  await expect(page.locator('#relief-0-0')).toHaveCount(0);
  await page.check('#relief-0');
  await expect(page.locator('#relief-0-0')).toBeVisible();
  await expect(page.locator('#reachOut-0-0')).toContainText(/relief [\d.]+ mm/);
  await expect(page.locator('#pieceStatus')).toContainText('One piece');
});

test('decorate: windows, then a hole placed with the Add hole tool, selected and editable', async ({ page }) => {
  await open(page, 'C-1');
  await page.click('#s4');
  await page.click('#nav-piece');
  await page.check('#windowsOn');
  await expect(page.locator('#pieceStatus')).toContainText('One piece');
  await page.click('#windowFrom-face');
  await expect(page.locator('#windowFrom-face')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pieceStatus')).toContainText('One piece');
  const box = (await page.locator('#face').boundingBox())!;
  // with the Select tool a click on the piece selects it rather than cutting a hole
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.locator('#editorCard h2')).toHaveText('Whole piece');
  await page.click('#tool-hole');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.locator('#editorCard h2')).toHaveText('Hole 1');
  await page.fill('#hole-0', '4');
  await expect(page.locator('#pieceStatus')).toContainText('One piece');
  // back to Select: clicking the hole selects it again
  await page.click('#tool-select');
  await page.click('#deselect');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.locator('#editorCard h2')).toHaveText('Hole 1');
  await page.click('#hole-0-remove');
  await expect(page.locator('#nav-hole-0')).toHaveCount(0);
});

test('the address carries every choice, and opening it restores them', async ({ page, context }) => {
  await open(page, 'sC-5.1');
  await page.click('#s4');
  await page.click('#nav-piece');
  await page.check('#windowsOn');
  await settings(page);
  await page.click('#exact-inside');
  await expect(page).toHaveURL(/p=sC-5\.1.*step=5.*sheet=200,3,inside.*cfg=/);
  const url = page.url();
  // a fresh browser with nothing saved
  const other = await context.browser()!.newContext({ viewport: { width: 1400, height: 900 } });
  const fresh = await other.newPage();
  await fresh.goto(url);
  await expect(fresh.locator('#polyName')).toHaveText('sC-5.1');
  await expect(fresh.locator('#s4')).toHaveAttribute('aria-pressed', 'true');
  await fresh.click('#nav-piece');
  await expect(fresh.locator('#windowsOn')).toBeChecked();
  await settings(fresh);
  await expect(fresh.locator('#exact-inside')).toHaveAttribute('aria-pressed', 'true');
  await other.close();
});

test('check: a one-click fix makes the cube work, and undo puts it back', async ({ page }) => {
  await open(page, 'C-1');
  await page.click('#s3');
  await settings(page);
  await page.click('#exact-middle');
  await expect(page.locator('#verdict')).toHaveText('Needs fixes');
  await page.getByRole('button', { name: 'Finger-joint the edges' }).click();
  await expect(page.locator('#verdict')).toHaveText('Works: ready to cut');
  await expect(page.locator('#pieceStatus')).toContainText('Works');
  await page.click('#undoFix');
  await expect(page.locator('#verdict')).toHaveText('Needs fixes');
});

test('catalogue: badges, a works filter, and polyhedra open on their solved design', async ({ page }) => {
  await open(page, 'C-1');
  await expect(page.locator('.item.solved').first()).toBeVisible();
  await page.check('#onlyWorks');
  const names = await page.locator('.list .item > span:not(.xc)').allInnerTexts();
  expect(names.join(' ')).toContain('C-1');
  await page.uncheck('#onlyWorks');
  await page.click('#s3');
  await expect(page.locator('#verdict')).toHaveText('Works: ready to cut');
});

test('make it work: the solver fixes a broken setup, and undo puts it back', async ({ page }) => {
  await open(page, 'C-1');
  await page.click('#s3');
  await settings(page);
  await page.click('#exact-middle');
  await expect(page.locator('#verdict')).toHaveText('Needs fixes');
  await page.click('#makeItWork');
  await expect(page.locator('#verdict')).toHaveText('Works: ready to cut', { timeout: 20_000 });
  await page.click('#undoFix');
  await expect(page.locator('#verdict')).toHaveText('Needs fixes');
});
