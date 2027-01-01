/**
 * Tool policy for the HTTP (phone / remote) transport.
 * Anything reachable over the internet gets a tighter surface than local stdio.
 */
import { jsonResult } from './tools/_format.js';
import { captureInlineImage } from './core/capture.js';
import { getAccount } from './core/trading.js';

// Raw page control can run any script in, or click anything in, a logged-in
// TradingView session, including live-broker order buttons.
export const RAW_UI_TOOLS = new Set([
  'ui_evaluate', 'ui_click', 'ui_mouse_click', 'ui_keyboard', 'ui_type_text',
]);

const TRADE_WRITE_TOOLS = new Set(['trade_place', 'trade_modify', 'trade_close', 'trade_cancel']);

export const REMOTE_INSTRUCTIONS = `

REMOTE SESSION: the user is probably on a phone, away from the computer running TradingView.
- Keep replies short. capture_screenshot returns the image directly.
- batch_run screenshots are only saved on the computer; use capture_screenshot to show a chart.
- Raw UI control tools may be unavailable in this mode.`;

/** These arguments end up in file paths on the host, so refuse anything path-like. */
export function checkArgs(args = {}) {
  if (args.rules_path) throw new Error('rules_path is not available remotely; the default rules.json is used.');
  for (const key of ['filename', 'date']) {
    if (args[key] && !/^[\w-]+$/.test(args[key])) {
      throw new Error(`${key} may only contain letters, numbers, "-" and "_"`);
    }
  }
}

async function assertPaperBroker() {
  const { broker_id } = await getAccount();
  if (!/paper/i.test(String(broker_id ?? ''))) {
    throw new Error(`Refused: active broker is "${broker_id ?? 'unknown'}", not Paper Trading. Remote trading is paper only.`);
  }
}

export function remoteHost(server, { allTools = false } = {}) {
  return {
    tool(name, description, schema, handler) {
      if (!allTools && RAW_UI_TOOLS.has(name)) return;
      server.tool(name, description, schema, async (args, extra) => {
        try {
          checkArgs(args);
          if (TRADE_WRITE_TOOLS.has(name)) await assertPaperBroker();
          if (name === 'capture_screenshot') {
            return { content: [{ type: 'image', ...(await captureInlineImage(args)) }] };
          }
        } catch (err) {
          return jsonResult({ success: false, error: err.message }, true);
        }
        return handler(args, extra);
      });
    },
  };
}
