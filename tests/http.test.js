/** HTTP (mobile) transport tests. No TradingView needed. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createMobileServer } from '../src/http.js';
import { RAW_UI_TOOLS, checkArgs } from '../src/remote-tools.js';

const TOKEN = 'test-token-'.padEnd(40, 'x');

async function start(opts = {}) {
  const server = createMobileServer({ token: TOKEN, ...opts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/mcp` };
}

async function connect(url) {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
  }));
  return client;
}

describe('mobile HTTP server', () => {
  let server, url;
  before(async () => { ({ server, url } = await start()); });
  after(() => { server.closeAllConnections(); server.close(); });

  const post = (headers, body = '{}', target = url) => fetch(target, { method: 'POST', headers, body });
  const auth = { authorization: `Bearer ${TOKEN}` };

  it('rejects missing, wrong and URL-borne tokens', async () => {
    assert.equal((await post({})).status, 401);
    assert.equal((await post({ authorization: 'Bearer wrong' })).status, 401);
    assert.equal((await post({}, '{}', `${url}?token=${TOKEN}`)).status, 401);
    assert.equal((await fetch(url)).status, 401);
  });

  it('handles bad requests', async () => {
    assert.equal((await fetch(url, { headers: auth })).status, 405);
    assert.equal((await post(auth, 'not json')).status, 400);
    assert.equal((await post(auth, '{}', url.replace('/mcp', '/other'))).status, 404);
    assert.equal((await post(auth, 'x'.repeat(5 * 1024 * 1024))).status, 413);
  });

  it('refuses weak tokens', () => {
    assert.throws(() => createMobileServer({ token: 'short' }));
    assert.throws(() => createMobileServer({}));
  });

  it('serves tools to an MCP client without raw UI control', async () => {
    const client = await connect(url);
    const names = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(names.includes('chart_get_state') && names.includes('capture_screenshot'));
    for (const name of RAW_UI_TOOLS) assert.ok(!names.includes(name), name);
    await client.close();
  });

  it('runs a tool and blocks path-like arguments', async () => {
    const client = await connect(url);
    const source = '//@version=6\nindicator("x")\nplot(close)';
    const ok = await client.callTool({ name: 'pine_analyze', arguments: { source } });
    assert.equal(JSON.parse(ok.content[0].text).success, true);
    const bad = await client.callTool({ name: 'session_get', arguments: { date: '../../secret' } });
    assert.equal(bad.isError, true);
    await client.close();
  });

  it('exposes every tool with allTools', async () => {
    const full = await start({ allTools: true });
    const client = await connect(full.url);
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const name of RAW_UI_TOOLS) assert.ok(names.includes(name), name);
    await client.close();
    full.server.closeAllConnections();
    full.server.close();
  });
});

describe('checkArgs', () => {
  it('refuses paths and accepts plain values', () => {
    assert.throws(() => checkArgs({ rules_path: '/etc/x.json' }));
    assert.throws(() => checkArgs({ filename: 'a/b' }));
    checkArgs({ filename: 'my_chart', date: '2026-01-02' });
    checkArgs(undefined);
  });
});
