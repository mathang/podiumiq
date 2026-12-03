import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const URL = process.env.PODIUMIQ_URL || 'http://127.0.0.1:4174';
const OUT_DIR =
  process.env.VERIFY_OUT_DIR ||
  '/Users/ross_mac/.gemini/antigravity/brain/2f852558-ae39-4f53-94c9-94b1887f052f/verification';

fs.mkdirSync(OUT_DIR, { recursive: true });

function findLocalChromium() {
  const cacheDir = '/Users/ross_mac/Library/Caches/ms-playwright';
  const entries = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const dir of entries) {
    const arm = path.join(cacheDir, dir, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');
    if (fs.existsSync(arm)) return arm;
    const x64 = path.join(cacheDir, dir, 'chrome-mac', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');
    if (fs.existsSync(x64)) return x64;
  }
  throw new Error('Could not find local Playwright Chromium executable in ' + cacheDir);
}

async function debugState(page) {
  return page.evaluate(() => window.__PODIUMIQ_DEBUG__.getState());
}

async function waitForPhase(page, targetPhase, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const s = await debugState(page);
    if (s.phase === targetPhase) return s;
    await page.waitForTimeout(60);
  }
  const latest = await debugState(page);
  throw new Error(`Timed out waiting for phase "${targetPhase}"; stuck at ${JSON.stringify(latest)}`);
}

async function run() {
  const executablePath = findLocalChromium();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.week-pin-card');
    const pinCount = await page.locator('.week-pin-card').count();
    if (pinCount !== 12) throw new Error(`Expected 12 week pins, got ${pinCount}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-hub-1440.png') });

    // Open Locker -> switch to Arcade timing (fast reading for verification) & custom nickname
    await page.click('#btn-open-locker');
    await page.fill('#inp-nickname', 'RossCoach');
    await page.selectOption('#sel-timing', 'arcade');
    await page.click('#locker-save');

    // ==================== 110M HURDLES PLAYTEST ====================
    await page.click('#btn-play-hurdles');
    await page.waitForSelector('canvas.podium-canvas');

    // Wait for race to start (either auto or space)
    await waitForPhase(page, 'running', 6000);

    // Hurdle 1: verify reading lock, capture Focus screenshot, snap fast+correct
    await waitForPhase(page, 'focus-reading', 8000);
    const lockedCount = await page.locator('#focus-options-grid button:disabled').count();
    if (lockedCount !== 4) throw new Error(`Expected 4 locked options during reading, got ${lockedCount}`);

    const st1 = await waitForPhase(page, 'focus-answering', 10000);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-hurdles-focus-1440.png') });
    await page.click(`#focus-options-grid button[data-option-id="${st1.correctOptionId}"]`);

    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-hurdles-action-1440.png') });

    // Hurdle 2: answer incorrectly -> expect +0.80s penalty
    const st2 = await waitForPhase(page, 'focus-answering', 12000);
    const wrongBtn = page.locator(`#focus-options-grid button:not([data-option-id="${st2.correctOptionId}"])`).first();
    await wrongBtn.click();
    await page.waitForTimeout(150);
    const afterCrash = await debugState(page);
    if (Math.abs(afterCrash.penaltySec - 0.8) > 0.01) {
      throw new Error(`Expected +0.80s crash penalty, got ${afterCrash.penaltySec}`);
    }

    // Complete Hurdles 3..8
    for (let h = 3; h <= 8; h++) {
      const st = await waitForPhase(page, 'focus-answering', 10000);
      await page.click(`#focus-options-grid button[data-option-id="${st.correctOptionId}"]`);
    }

    await waitForPhase(page, 'finished', 12000);
    await page.waitForSelector('#res-hub');
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-hurdles-results-1440.png') });
    await page.click('#res-hub');
    await page.waitForSelector('#btn-play-shooting');

    // ==================== 10M AIR RIFLE PLAYTEST ====================
    await page.click('#btn-play-shooting');
    await page.waitForSelector('canvas.podium-canvas');

    for (let shot = 1; shot <= 5; shot++) {
      const st = await waitForPhase(page, 'focus-answering', 8000);
      if (shot === 2) {
        // Deliberately trigger Heavy Wobble on shot 2
        await page.locator(`#focus-options-grid button:not([data-option-id="${st.correctOptionId}"])`).first().click();
        await waitForPhase(page, 'aiming', 3000);
        const aimHeavy = await debugState(page);
        if (aimHeavy.wobbleTier !== 'heavy') throw new Error(`Expected heavy wobble on shot 2, got ${aimHeavy.wobbleTier}`);
        await page.waitForTimeout(650);
        await page.screenshot({ path: path.join(OUT_DIR, 'verify-shooting-heavy-1440.png') });
      } else {
        await page.click(`#focus-options-grid button[data-option-id="${st.correctOptionId}"]`);
        await waitForPhase(page, 'aiming', 3000);
        await page.waitForTimeout(650);
        if (shot === 1) {
          await page.screenshot({ path: path.join(OUT_DIR, 'verify-shooting-aim-1440.png') });
        }
      }
      await page.click('#btn-fire-rifle');
      await page.waitForSelector('#btn-single-review-continue');
      await page.click('#btn-single-review-continue');
    }

    await waitForPhase(page, 'finished', 5000);
    await page.waitForSelector('.telemetry-lab-panel');
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-shooting-results-1440.png') });
    await page.click('#res-hub');

    // ==================== MOBILE PORTRAIT (390x844) ====================
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const portraitOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (portraitOverflow) throw new Error('Mobile portrait hub overflowed horizontally');
    await page.click('#btn-play-hurdles');
    await waitForPhase(page, 'focus-answering', 10000);
    const optHeight = await page.locator('.focus-option-btn').first().evaluate((el) => el.getBoundingClientRect().height);
    if (optHeight < 44) throw new Error(`Portrait option height < 44px: ${optHeight}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-mobile-portrait.png') });
    await page.click('#btn-hud-exit');

    // ==================== MOBILE LANDSCAPE (844x390) ====================
    await page.setViewportSize({ width: 844, height: 390 });
    await page.click('#btn-play-shooting');
    const stLand = await waitForPhase(page, 'focus-answering', 8000);
    await page.click(`#focus-options-grid button[data-option-id="${stLand.correctOptionId}"]`);
    await waitForPhase(page, 'aiming', 3000);
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-mobile-landscape.png') });

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(`Console/Page errors: ${JSON.stringify({ consoleErrors, pageErrors })}`);
    }

    console.log(JSON.stringify({
      ok: true,
      pinCount,
      afterCrashPenaltySec: afterCrash.penaltySec,
      portraitOverflow,
      optHeight: Math.round(optHeight),
      consoleErrors: 0,
      pageErrors: 0,
    }));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
