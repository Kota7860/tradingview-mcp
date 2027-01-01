/**
 * Core screenshot/capture logic.
 */
import { getClient, evaluate, getChartCollection } from '../connection.js';
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCREENSHOT_DIR = join(dirname(dirname(__dirname)), 'screenshots');

async function getRegionClip(region) {
  let clip = undefined;

  if (region === 'chart') {
    const bounds = await evaluate(`
      (function() {
        var el = document.querySelector('[data-name="pane-canvas"]')
          || document.querySelector('[class*="chart-container"]')
          || document.querySelector('canvas');
        if (!el) return null;
        var rect = el.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      })()
    `);
    if (bounds) clip = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, scale: 1 };
  } else if (region === 'strategy_tester') {
    const bounds = await evaluate(`
      (function() {
        var el = document.querySelector('[data-name="backtesting"]')
          || document.querySelector('[class*="strategyReport"]');
        if (!el) return null;
        var rect = el.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      })()
    `);
    if (bounds) clip = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, scale: 1 };
  }
  return clip;
}

export async function captureScreenshot({ region, filename, method } = {}) {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });

  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const fname = filename || `tv_${region}_${ts}`;
  const filePath = join(SCREENSHOT_DIR, `${fname}.png`);

  if (method === 'api') {
    try {
      const colPath = await getChartCollection();
      await evaluate(`${colPath}.takeScreenshot()`);
      return {
        success: true, method: 'api',
        note: 'takeScreenshot() triggered — TradingView will save/show the screenshot via its own UI',
      };
    } catch {
      // Fall through to CDP method
    }
  }

  const client = await getClient();
  const clip = await getRegionClip(region);

  const params = { format: 'png' };
  if (clip) params.clip = clip;

  const { data } = await client.Page.captureScreenshot(params);
  writeFileSync(filePath, Buffer.from(data, 'base64'));

  return {
    success: true, method: 'cdp', file_path: filePath, region,
    size_bytes: Buffer.from(data, 'base64').length,
  };
}

// claude.ai rejects tool results over ~150k characters, so stay below that.
const MAX_INLINE_BASE64 = 130_000;

/**
 * Capture a JPEG small enough to return inline in a tool result.
 * For remote clients, which cannot open a file path on this computer.
 */
export async function captureInlineImage({ region } = {}) {
  const client = await getClient();
  let clip = await getRegionClip(region);
  if (!clip) {
    const { width, height } = await evaluate('({ width: window.innerWidth, height: window.innerHeight })');
    clip = { x: 0, y: 0, width, height, scale: 1 };
  }
  const dpr = (await evaluate('window.devicePixelRatio')) || 1;

  const attempts = [[1440, 75], [1280, 60], [1024, 50], [800, 40], [640, 30]];
  for (const [maxWidth, quality] of attempts) {
    const scale = Math.min(1, maxWidth / (clip.width * dpr));
    const { data } = await client.Page.captureScreenshot({ format: 'jpeg', quality, clip: { ...clip, scale } });
    if (data.length <= MAX_INLINE_BASE64) return { data, mimeType: 'image/jpeg' };
  }
  throw new Error('Screenshot is too large to send. Try region "chart".');
}
