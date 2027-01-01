# Use TradingView MCP from your phone

TradingView Desktop still runs on your computer; your phone talks to it through Claude.
**The computer must be on, awake, and have TradingView open in debug mode** (`scripts/launch_tv_debug*`).

| | Option A: Remote Control | Option B: Claude chat connector |
|---|---|---|
| Where on the phone | Claude app → **Code** tab | Claude app → normal chats |
| Setup | One command | Tunnel + connector |
| Exposed to the internet | No (outbound connections only) | Yes, protected by a token |
| Plan | Pro, Max, Ultra, Team, Enterprise | Any (Free allows one custom connector) |

Start with A. Use B if you want TradingView inside ordinary Claude chats.

## Option A: Remote Control

On the computer:

```bash
claude mcp add --scope user tradingview -- node /full/path/to/tradingview-mcp/src/server.js   # once
cd /full/path/to/tradingview-mcp
claude remote-control
```

Press **space** to show a QR code and scan it with your phone, or open the session in the
Claude app's Code tab. Then ask: *"Use tv_health_check"*. Keep the terminal open.

## Option B: Claude chat connector

```
Claude app → Anthropic's cloud → HTTPS tunnel → npm run mobile → TradingView Desktop
```

### 1. Start the server

```bash
npm install
npm run mobile
```

The first run prints an access token. Copy it. It is stored in `~/.tradingview-mcp/mobile-token`.

### 2. Start an HTTPS tunnel (second terminal)

**Tailscale Funnel** keeps the same address every time. Install Tailscale, sign in, then:

```bash
tailscale funnel --bg 8787
tailscale funnel status     # shows https://your-computer.your-tailnet.ts.net
```

The first run may ask you to enable Funnel for your account. Use the default port 443, because
Claude does not connect to other ports. Funnel stays on across reboots;
`tailscale funnel reset` turns it off and clears your Funnel configuration.

**Cloudflare quick tunnel** needs no account, but the address changes every time you restart it:

```bash
cloudflared tunnel --url http://localhost:8787
```

### 3. Add the connector (in a browser, once)

1. Open <https://claude.ai/customize/connectors> → **+ Add** → **Add custom connector**.
2. URL: your tunnel address followed by `/mcp`, e.g. `https://your-computer.your-tailnet.ts.net/mcp`.
3. Sign-in method: **API key**. Paste the token, and under **Send as** choose **Authorization: Bearer**
   (do not type "Bearer" yourself).
4. Click **Add**.

### 4. Use it on the phone

Open the Claude app with the same account, enable the connector in a chat, and ask:
*"Check TradingView is connected, then show me a screenshot of my chart."*

## What is different in Option B

- Screenshots come back as images in the chat instead of a file path. `batch_run` screenshots are still only saved on the computer.
- Trading is **paper only**: placing, modifying, closing and cancelling are all refused unless the active broker is confirmed as Paper Trading.
- `ui_evaluate`, `ui_click`, `ui_mouse_click`, `ui_keyboard` and `ui_type_text` are off, because they could reach live-broker buttons or run scripts in your logged-in session. `npm run mobile -- --all-tools` turns them on, which **also bypasses the paper-only protection**.

## Security

- Anyone with the address **and** the token can control your chart, alerts, Pine scripts and paper account. Treat the token like a password.
- Leaked it? Run `npm run mobile -- --reset-token`, then update the connector.
- Stop `npm run mobile` or the tunnel when you are not using it.
- Only tunnel port 8787. **Never tunnel port 9222**; it has no password.

## Troubleshooting

| Problem | Fix |
|---|---|
| Connector will not connect | URL must end in `/mcp`, and both the server and the tunnel must be running |
| 401 / sign-in error | Get the token with `npm run mobile -- --show-token` and re-enter it |
| Connects, but tools fail with a CDP error | TradingView is not open in debug mode; use the launch script or ask Claude to run `tv_launch` |
| Worked before, now offline | Computer asleep, or the Cloudflare address changed |
| Port 8787 in use | Set `TV_MCP_PORT`, and tunnel that port instead |
