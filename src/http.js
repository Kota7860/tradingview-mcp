#!/usr/bin/env node
/**
 * Streamable HTTP entry point, for using this server from the Claude phone app.
 *
 * Listens on localhost only. Put an HTTPS tunnel in front of it (see
 * MOBILE_SETUP.md) and every request still needs the bearer token.
 */
import { createServer as createHttpServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './create-server.js';
import { REMOTE_INSTRUCTIONS, remoteHost } from './remote-tools.js';

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MIN_TOKEN_LENGTH = 32;
const TOKEN_FILE = join(homedir(), '.tradingview-mcp', 'mobile-token');

const sha256 = (s) => createHash('sha256').update(s).digest();

function isAuthorized(req, token) {
  const match = /^Bearer +(\S+)$/i.exec(req.headers.authorization || '');
  return !!match && timingSafeEqual(sha256(match[1]), sha256(token));
}

function reply(res, status, message, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('Request body too large'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

export function createMobileServer({ token, allTools = false }) {
  if (!token || token.length < MIN_TOKEN_LENGTH || /\s/.test(token)) {
    throw new Error(`Token must be at least ${MIN_TOKEN_LENGTH} characters with no spaces`);
  }
  return createHttpServer(async (req, res) => {
    try {
      if (req.url.split('?')[0] !== '/mcp') return reply(res, 404, 'Not found');
      if (!isAuthorized(req, token)) return reply(res, 401, 'Unauthorized', { 'www-authenticate': 'Bearer' });
      if (req.method !== 'POST') return reply(res, 405, 'Method not allowed', { allow: 'POST' });

      const body = await readBody(req);
      // Stateless: a fresh server per request, so phone reconnects never hit a
      // stale session. The TradingView connection itself is shared. Plain JSON
      // responses because Cloudflare quick tunnels do not carry SSE.
      const server = createServer({
        wrapHost: (s) => remoteHost(s, { allTools }),
        extraInstructions: REMOTE_INSTRUCTIONS,
      });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { transport.close(); server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      if (!err.status) console.error('Request failed:', err.message);
      if (!res.headersSent) reply(res, err.status || 500, err.status ? err.message : 'Internal error', { connection: 'close' });
    }
  });
}

/** The token lives outside the repo so it can never be committed. */
function loadToken(reset) {
  if (process.env.TV_MCP_TOKEN) return { token: process.env.TV_MCP_TOKEN, created: false };
  if (!reset && existsSync(TOKEN_FILE)) return { token: readFileSync(TOKEN_FILE, 'utf8').trim(), created: false };
  const token = randomBytes(32).toString('base64url');
  mkdirSync(dirname(TOKEN_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(TOKEN_FILE, token + '\n', { mode: 0o600 });
  return { token, created: true };
}

function main() {
  const flags = new Set(process.argv.slice(2));
  const port = Number(process.env.TV_MCP_PORT || 8787);
  const allTools = flags.has('--all-tools');
  const { token, created } = loadToken(flags.has('--reset-token'));

  const server = createMobileServer({ token, allTools });
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is in use. Set TV_MCP_PORT to another port.` : err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`TradingView MCP (mobile) listening on http://127.0.0.1:${port}/mcp`);
    console.log(created || flags.has('--show-token')
      ? `\nAccess token (treat it like a password):\n  ${token}\n`
      : 'Using your saved token. Run with --show-token to see it, --reset-token to replace it.');
    if (allTools) console.log('WARNING: --all-tools lets remote sessions run scripts and click anything in TradingView.');
    console.log('Next: start an HTTPS tunnel to this port. See MOBILE_SETUP.md.');
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
