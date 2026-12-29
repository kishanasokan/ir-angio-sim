import { PAD_AXES, PAD_BUTTONS } from '../../src/sim/core/records';
import { installFakeGamepad, setAxis, setButton } from './fakeGamepad';
import { expect, test } from './fixtures';

// The case suite: library, briefing, access, suite and debrief by keyboard, and the same controls from a gamepad.

test('a case runs from the library to the debrief with the keyboard', async ({ page, openApp }) => {
  await openApp();
  await page.getByTestId('open-cases').click();
  await page.getByTestId('case-iliac-stent').click();
  await page.getByTestId('start-guided').click();
  await page.getByTestId('skip-access').click();
  const suite = page.getByTestId('suite');

  // Hold a DSA run: step 1 is done once it is released. The case's own clock says how long, however slow the machine.
  await page.keyboard.down('f');
  await expect(suite).toContainText('Fluoro time 0:04', { timeout: 30_000 });
  await page.keyboard.up('f');
  await expect(suite).toHaveAttribute('data-step', '1');

  // The wire crosses the lesion, the catheter follows into the aorta.
  await page.keyboard.down('Space');
  await page.keyboard.down('w');
  await expect(suite).toContainText('Fluoro time 0:08', { timeout: 30_000 });
  await page.keyboard.up('w');
  await page.keyboard.down('ArrowUp');
  await expect(suite).toHaveAttribute('data-step', '2', { timeout: 20_000 });
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('Space');

  // The tray offers the stent; ending early shows what was left.
  await page.keyboard.press('b');
  await page.getByTestId('tab-treat').click();
  await page.getByTestId('pick-stent').click();
  await expect(page.getByTestId('tool-bar')).toContainText('Bare stent');
  await page.getByTestId('finish-case').click();
  await expect(page.getByTestId('debrief')).toContainText('Steps not completed');
});

test('a link opens a case and a gamepad moves the devices', async ({ page, openApp }) => {
  await installFakeGamepad(page);
  await openApp('/?case=ivc-filter');
  await expect(page.getByTestId('brief')).toContainText('IVC filter');
  await page.getByTestId('start-guided').click();
  await page.getByTestId('skip-access').click();
  await setAxis(page, PAD_AXES.rightY, -1);
  await setButton(page, PAD_BUTTONS.lt, 1);
  await expect(page.getByTestId('tip-vessel')).toHaveText(/iliac vein|vena cava/i, { timeout: 20_000 });
  await page.waitForTimeout(1500);
  await setAxis(page, PAD_AXES.rightY, 0);
  await setAxis(page, PAD_AXES.leftY, -1);
  await expect(page.getByTestId('suite')).toHaveAttribute('data-step', '1', { timeout: 20_000 });
});

test('on a phone, the thumb pads drive the devices and the screen fits', async ({ page, openApp }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await openApp('/?case=ivc-filter');
  await page.getByTestId('start-guided').click();
  await page.getByTestId('skip-access').click();
  const pad = page.getByTestId('pad-inner');
  const box = await pad.boundingBox();
  if (!box) throw new Error('no thumb pad');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 60, { steps: 3 });
  // Fluoro comes on by itself while a thumb is on a pad.
  await expect(page.getByTestId('suite')).toContainText('Fluoro time 0:02', { timeout: 30_000 });
  await page.mouse.up();
  const size = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.scrollHeight,
  ]);
  expect(size[0]).toBeLessThanOrEqual(390);
  expect(size[1]).toBeLessThanOrEqual(760);
});
