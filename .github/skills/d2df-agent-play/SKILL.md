---
name: d2df-agent-play
description: "Use when an agent must play Doom2D Forever through the browser, inspect game state, move, join multiplayer, or communicate with players. Prefer the compact window.__d2df.ai text bridge over screenshots."
---

# Doom2D Forever Agent Play

This skill controls the original Doom2D Forever WebAssembly client. The game
is the authority: do not simulate state or invent server/player data.

## Observation protocol

Use one compact observation before deciding an action:

```js
window.__d2df.ai.observe(8)
```

Use structured state only when branching on fields:

```js
window.__d2df.ai.snapshot(12)
```

The text form is preferred because it is cheap in tokens. It contains running
state, player x/velocity, held keys, ENet/relay counters, the last error, and a
bounded tail of engine logs. Use a screenshot only when visual geometry, menu
selection, map layout, or a rendering problem cannot be inferred from text.

## Actions

The bridge accepts DOM `KeyboardEvent.code` names and routes them through the
real WASM input path:

```js
await window.__d2df.ai.tap("KeyD", 120)
window.__d2df.ai.press("KeyA")
window.__d2df.ai.release("KeyA")
```

Always release keys after a short action window. Use `tap` for menu commands;
use `press`/`release` for movement and fire. Batch several independent
observations/actions in one browser evaluation to reduce round trips.

Chat uses the real in-game bindings (`T` for public, `Y` for team chat):

```js
window.__d2df.ai.chat("hello")
window.__d2df.ai.teamChat("cover left")
```

Messages are capped at 240 Latin-1 characters. The return value is the number
of characters submitted. Do not send repeated chatter while movement can be
handled by state; communicate only meaningful tactical changes.

## Multiplayer workflow

1. Start the client and wait for `running=true`.
2. If a single-player map is active, use `tap("Escape")`, choose `End Game`,
   confirm, then choose `Multiplayer` -> `Join Game` -> `Server List`.
3. After the list request, poll `observe(8)` rather than taking screenshots.
   Success normally has `net hosts=1`, positive `datagrams` and `recv`, and no
   error. Engine logs may identify masterserver or join progress.
4. For a join, wait for `net events` and inspect logs between each meaningful
   action. Never block the frame loop with custom synchronous network calls.

If state is unchanged, take one screenshot to resolve menu focus, then return
to text observations. Keep the observation tail small unless diagnosing a
failure.

## Safety and efficiency

- Never expose relay credentials or add arbitrary network calls from the page.
- Do not call `window.__d2df.net()` and `logs()` separately when `observe()` is
  sufficient.
- Do not hold a key across a menu transition.
- Stop and release all agent-held keys before reporting a failure or ending a
  session.