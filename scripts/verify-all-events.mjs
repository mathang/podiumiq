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
    const arm = path.join(
      cacheDir,
      dir,
      'chrome-mac-arm64',
      'Google Chrome for Testing.app',
      'Contents',
      'MacOS',
      'Google Chrome for Testing'
    );
    if (fs.existsSync(arm)) return arm;
    const x64 = path.join(
      cacheDir,
      dir,
      'chrome-mac',
      'Google Chrome for Testing.app',
      'Contents',
      'MacOS',
      'Google Chrome for Testing'
    );
    if (fs.existsSync(x64)) return x64;
  }
  throw new Error('Could not find local Playwright Chromium executable in ' + cacheDir);
}

async function debugState(page) {
  return page.evaluate(() => window.__PODIUMIQ_DEBUG__.getState());
}

const SCREENSHOT_TARGETS = {
  1: 'verify-w01-sprint.png',
  2: 'verify-w02-slalom.png',
  3: 'verify-w03-javelin.png',
  6: 'verify-w06-swimming.png',
  7: 'verify-w07-velodrome.png',
  8: 'verify-w08-weightlifting.png',
  9: 'verify-w09-fencing.png',
  10: 'verify-w10-climbing.png',
  11: 'verify-w11-diving.png',
  12: 'verify-w12-triathlon.png',
};

async function playWeekEvent(page, week) {
  const startedAt = Date.now();
  await page.click(`.week-pin-card[data-week="${week}"]`);
  await page.waitForSelector('canvas.podium-canvas');

  let checkedReadingLock = false;
  let capturedActionShot = false;
  let lastActionMs = 0;
  let lastFocusId = null;

  const deadlineMs = Date.now() + 260_000;
  while (Date.now() < deadlineMs) {
    const s = await debugState(page);
    if (s.screen !== 'arena') {
      await page.waitForTimeout(80);
      continue;
    }

    if (s.phase === 'finished') {
      await page.waitForSelector('#res-hub', { timeout: 10000 });
      if (week === 12) {
        await page.screenshot({ path: path.join(OUT_DIR, 'verify-w12-results.png') });
      }
      await page.click('#res-hub');
      await page.waitForSelector('.week-pin-card', { timeout: 10000 });
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      console.log(`[W${week}] ${s.event} completed in ${elapsedSec}s`);
      return;
    }

    // Handle between-round review modal if open
    const continueBtn = page.locator('#btn-single-review-continue');
    if (await continueBtn.isVisible().catch(() => false)) {
      await continueBtn.click();
      await page.waitForTimeout(80);
      continue;
    }

    if (s.phase === 'focus-reading') {
      if ((week === 1 || week === 4 || week === 12) && !checkedReadingLock) {
        const disabledCount = await page.locator('#focus-options-grid button:disabled').count();
        if (disabledCount !== 4) {
          throw new Error(`W${week} focus-reading lock expected 4 disabled options, got ${disabledCount}`);
        }
        checkedReadingLock = true;
      }
      await page.waitForTimeout(60);
      continue;
    }

    if (s.phase === 'focus-answering') {
      if (s.correctOptionId && s.activeQuestionId !== lastFocusId) {
        lastFocusId = s.activeQuestionId;
        await page.click(`#focus-options-grid button[data-option-id="${s.correctOptionId}"]`);
        await page.waitForTimeout(100);
      } else {
        await page.waitForTimeout(50);
      }
      continue;
    }

    const now = Date.now();
    // Event-specific interactive phase driving + live 3D screenshot capture
    if (week === 1) {
      if (s.phase === 'running' && now - lastActionMs > 180) {
        lastActionMs = now;
        await page.keyboard.press('Space');
        if (!capturedActionShot && (s.playerZ ?? 0) > 15) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[1]) });
          capturedActionShot = true;
        }
      }
    } else if (week === 2) {
      if (s.phase === 'paddling') {
        if (!capturedActionShot && (s.kayakZ ?? 0) > 20) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[2]) });
          capturedActionShot = true;
        }
        if (now - lastActionMs > 220) {
          lastActionMs = now;
          await page.keyboard.press('Space');
        }
      }
    } else if (week === 3) {
      if (s.phase === 'runway-aim' && now - lastActionMs > 250) {
        lastActionMs = now;
        await page.click('#dyn-primary-btn').catch(() => page.keyboard.press('Space'));
      } else if (s.phase === 'flight' && !capturedActionShot) {
        await page.waitForTimeout(160);
        await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[3]) });
        capturedActionShot = true;
      }
    } else if (week === 5) {
      if (s.phase === 'aiming' && now - lastActionMs > 200) {
        lastActionMs = now;
        await page.click('#btn-fire-rifle').catch(() => page.keyboard.press('Space'));
      }
    } else if (week === 6) {
      if (s.phase === 'swimming') {
        if (!capturedActionShot && (s.distanceMetres ?? 0) > 10) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[6]) });
          capturedActionShot = true;
        }
        if (now - lastActionMs > 220) {
          lastActionMs = now;
          await page.keyboard.press('Space');
        }
      }
    } else if (week === 7) {
      if (s.phase === 'cycling') {
        if (!capturedActionShot && (s.distanceMetres ?? 0) > 35) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[7]) });
          capturedActionShot = true;
        }
        if (now - lastActionMs > 450) {
          lastActionMs = now;
          await page.keyboard.press('Space');
        }
      }
    } else if (week === 8) {
      if (s.phase === 'choose-load' && now - lastActionMs > 180) {
        lastActionMs = now;
        if (!capturedActionShot) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[8]) });
          capturedActionShot = true;
        }
        await page.click('#event-controls-bar button[data-weight-id="165"]');
      } else if (s.phase === 'jerk-balance' && now - lastActionMs > 200) {
        lastActionMs = now;
        await page.click('#dyn-primary-btn').catch(() => page.keyboard.press('Space'));
      }
    } else if (week === 9) {
      if (s.phase === 'parry-window' && now - lastActionMs > 150) {
        lastActionMs = now;
        if (!capturedActionShot) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[9]) });
          capturedActionShot = true;
        }
        const targetBtn = s.rivalTargetLine === 'LOW' ? '#dyn-parry-low' : '#dyn-parry-high';
        await page.click(targetBtn).catch(() => page.keyboard.press('Space'));
      }
    } else if (week === 10) {
      if (s.phase === 'climbing') {
        if (!capturedActionShot && (s.heightMetres ?? 0) >= 2.0) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[10]) });
          capturedActionShot = true;
        }
        if (now - lastActionMs > 160) {
          lastActionMs = now;
          await page.keyboard.press('Space');
        }
      }
    } else if (week === 11) {
      if (s.phase === 'flight-rip' && now - lastActionMs > 300) {
        lastActionMs = now;
        if (!capturedActionShot) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[11]) });
          capturedActionShot = true;
        }
        await page.click('#dyn-primary-btn').catch(() => page.keyboard.press('Space'));
      }
    } else if (week === 12) {
      if (s.phase === 'racing') {
        if (!capturedActionShot && (s.distanceMetres ?? 0) > 35) {
          await page.screenshot({ path: path.join(OUT_DIR, SCREENSHOT_TARGETS[12]) });
          capturedActionShot = true;
        }
        if (now - lastActionMs > 250) {
          lastActionMs = now;
          await page.keyboard.press('Space');
        }
      }
    }

    await page.waitForTimeout(70);
  }

  const latest = await debugState(page);
  throw new Error(`Week ${week} timed out; last state: ${JSON.stringify(latest)}`);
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
    await page.waitForSelector('.week-pin-card.playable');
    const pinCount = await page.locator('.week-pin-card.playable').count();
    if (pinCount !== 12) throw new Error(`Expected 12 playable week cards, got ${pinCount}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-full-hub-spx101.png') });

    // Switch to SPX100 and verify subtitle & topic updates
    await page.click('#tab-spx100');
    const sub100 = await page.locator('#hub-course-subtitle').textContent();
    if (!sub100?.includes('SPX100')) throw new Error(`Expected SPX100 subtitle, got ${sub100}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-full-hub-spx100.png') });

    // Switch back to SPX101 and configure Locker
    await page.click('#tab-spx101');
    await page.click('#btn-open-locker');
    await page.fill('#inp-nickname', 'RossCoach');
    await page.selectOption('#sel-timing', 'arcade');
    await page.click('#locker-save');

    // Play ALL 12 events sequentially
    for (let w = 1; w <= 12; w++) {
      await playWeekEvent(page, w);
    }

    const completedText = await page.locator('#tally-completed').textContent();
    if (completedText?.trim() !== '12/12') {
      throw new Error(`Expected 12/12 completed tally, got "${completedText}"`);
    }

    // Open 12-Event Radar modal
    await page.click('#btn-open-radar');
    await page.waitForSelector('svg[aria-label="12-Event Sport Science Radar"]');
    const axisLabels = await page.locator('svg[aria-label="12-Event Sport Science Radar"] text').count();
    if (axisLabels !== 12) throw new Error(`Expected 12 SVG radar labels, got ${axisLabels}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-full-radar-1440.png') });
    await page.click('#radar-close');

    // Open Report & Export modal and verify PODIUM-SPX101 prefix
    await page.click('#btn-open-log');
    await page.waitForSelector('#log-code');
    const code = (await page.locator('#log-code').textContent())?.trim() ?? '';
    if (!code.startsWith('PODIUM-SPX101')) {
      throw new Error(`Expected completion code starting with PODIUM-SPX101, got "${code}"`);
    }
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-full-log-1440.png') });
    await page.click('#log-close');

    // Mobile portrait check (390x844) on Hub & active W1 Sprint
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-full-mobile-portrait-hub.png') });
    await page.click('.week-pin-card[data-week="12"]');
    await page.waitForSelector('canvas.podium-canvas');
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-full-mobile-portrait.png') });

    // Mobile landscape check (844x390) inside active Triathlon
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, 'verify-full-mobile-landscape.png') });

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(
        `Runtime errors detected.\nConsole: ${JSON.stringify(consoleErrors)}\nPage: ${JSON.stringify(pageErrors)}`
      );
    }

    console.log(
      JSON.stringify(
        {
          status: 'ALL 12 EVENTS PASSED',
          completedText,
          completionCode: code,
          consoleErrors: 0,
          pageErrors: 0,
          outDir: OUT_DIR,
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
