# Changelog

Все заметные изменения веб-порта Doom2D Forever. Формат близок к
[Keep a Changelog](https://keepachangelog.com/ru/1.1.0/).

Этот файл **обновляется вместе с кодом** (см. [AGENTS.project.md](AGENTS.project.md)).
Технические детали и как повторить порт — в [WEB-PORT.md](WEB-PORT.md).

## Unreleased

### Добавлено — LLM-обвязка для игры через веб-клиент

- `window.__d2df.ai` даёт токен-экономичное текстовое наблюдение и компактный
  структурированный snapshot состояния игрока, input, ENet/relay и логов.
- Агент может безопасно нажимать/удерживать клавиши, вводить текст и отправлять
  public/team chat через настоящий WASM input path; текст ограничен 240
  символами.
- Добавлены reusable skill и custom agent profile в `.github/` с multiplayer
  workflow и правилом text-first observation.

### Исправлено — повторная доставка пакетов при блокирующем poll

- Во время handshake и загрузки карты браузер не обрабатывает callbacks WS,
  поэтому relay выбирает один транспорт: активный WS или HTTP-очередь, без
  копии одного пакета в обоих каналах.
- Перед `recv(wait>0)` WS временно отсоединяется, чтобы ответ забирался из
  HTTP-очереди; после poll соединение восстанавливается.
- Masterserver больше не создаёт WS в blocking-режиме: WS включается только
  при `host_service(0)` в игровом rAF-цикле, без повторных закрытий при каждом
  опросе списка.
- ENet CONNECT к masterserver отправляется без optional `sent-time` header:
  сервер отвечает на такой initial handshake, но игнорирует CONNECT с этим
  флагом.

### Исправлено — повторный фатал WAD на Smolensk DM

- Скрин с Server List + «Your WAD is different» + «Could not connect to
  masterserver»: после фикса зависания join слал MAP_REQUEST по WebSocket
  **во время** блокирующего sync XHR. Браузер не флашит WS — канал 11
  молчит, локальный WAD не успевает спасти, если карта кастомная
  (`YE0F_DM.dfz`).
- WS send только в игровом цикле (`host_service(0)`). Handshake, список
  мастера и скачивание карты — строго HTTP.
- Если локальный WAD совпал по MD5 — **не ждём** канал 11 вообще.
- Long-poll через превью-прокси: wait ≥ 200 мс растягивается до 1.5 с.


### Исправлено — зависание после входа на сервер

- Join проходил (карта, HUD, `PLAYER####`), но кадр стоял: персонаж висел
  на лифте, WASD не работали. Две причины.
- **Догон тиков.** `g_Game_StartClient` блокирует поток на секунды
  (handshake + WAD). Следующий `ProcessMessage` считал
  `t := Time_Delta / 28ms` (сотни) и крутил `Update()` в том же Tick.
  Каждый апдейт слал позицию sync `POST /net/send`; через превью-прокси
  это замораживает rAF, WebSocket не открывается. На WEB после
  `NET: Connection successful` вызывается `ResetTimer()`, а догон
  ограничен `t <= 4`.
- **Мусор после full-state.** Первый большой стейт с сервера — ENet-фрагменты.
  Сборка через `Uint8Array.set` за концом буфера кидала `RangeError`;
  нулевой префикс `MSize` в `g_Net_Client_HandlePacket` крутил
  «unknown message ID: 0» бесконечно (Tick не возвращался). Теперь
  длины пейлоадов режутся по остатку, фрагменты склеиваются с clamp,
  `MSize=0` на WEB обрывает разбор, Tick логирует ошибку и **кадры
  продолжаются**.
- Локальный поиск карты смотрит и `maps/megawads/` (`AllMapDirs`), не только
  `maps/` — иначе COOP с `doom2d.wad` не находил `Doom2D.WAD`.

### Исправлено — «Your WAD is different from server's!»


- Вход на нативные серверы (Smolensk DM: `CTF2_NFK.dfz`, MD5 совпадает с
  комплектом в `public/game/maps/`) падал: `g_Res_DownloadMapWAD` сначала
  требовал ответ на канале загрузки (11), и при любом сбое этого канала
  **не смотрел** локальный WAD, хотя хеш уже пришёл в `NET_MSG_INFO`.
- Теперь локальный файл ищется по имени+MD5 **до** `Wait_MapInfo`. Если
  канал 11 молчит, но карта уже есть — join идёт. Каталоги
  `/maps/downloads` и `/wads/downloads` создаются заранее.
- Скачивание недостающих карт с сервера тоже заработало (канал 11,
  чанки 8 КБ): на Smolensk DM клиент скачал `YE0F_DM.dfz` и вошёл в игру
  (`Player joined the game`), без фатала про хеш.
- JS ENet больше не сжимает число каналов ниже 12 и сам доращивает
  канал 11; входящие фрагменты двигают reliable-seq, иначе пакет
  `NTF_SERVER_DONE` после чанков 8 КБ терялся.

### Исправлено — список серверов пустой

- «Could not connect to masterserver»: релей на WS-upgrade создавал **второй**
  UDP-сокет. CONNECT шёл с HTTP-сессии, ответ мастера — на другую. Теперь WS
  цепляется к той же сессии (`?id=`), send по WS после OPEN (HTTP — запас).
- `xhr.timeout` на синхронном XHR в браузере бросает `InvalidAccessError` —
  long-poll к мастеру никогда не ждал ответ. Таймаут только на сервере (`?wait=`).
- IP `dfms.doom2d.org` (46.30.41.71:25665) зашит — список не зависит от DNS.
- LAN-broadcast после неудачного мастера на WEB больше не крутит 500 мс.

### Исправлено — зависание Play (мультиплеерный релей)

- После первого фикса (`sys_Delay` в `ProcessLoading`) Play всё ещё замирал
  в превью: `g_Net_Slist_Pulse` каждый кадр создавал ENet-host, JS сразу
  делал sync `POST /net/open`, следующий кадр — `POST /net/close`. Локально
  ~7 мс на запрос, через превью-прокси — зависон.
- `host_create` / `socket_create` больше не открывают сессию релея.
  UDP открывается только когда клиент реально коннектится (`send` /
  `recv` с таймаутом). `close()` — асинхронный `fetch`, не sync XHR.
- Pascal: пустой список мастеров в `g_Net_Slist_Pulse` больше не падает в
  `enet_host_create` (всегда `exit`).

### Добавлено — мультиплеер (ветка `feature/multiplayer-enet-relay`)

- Браузерный клиент говорит с **нативными серверами Doom2D Forever**
  (протокол `NET_PROTOCOL_VER = 188`) через посредника WebSocket/HTTP ↔ UDP.
- `g_net.pas` / `g_netmaster.pas` не переписывались: Pascal вызывает те же
  `enet_*`, тела — трамплины в `ENet-Pascal/enet.pp` → WASM-модуль `enet` →
  TypeScript ENet 1.3 ([src/game/enet.ts](src/game/enet.ts)).
- Релей: [tools/udp-relay.mjs](tools/udp-relay.mjs). В превью он висит на
  том же `:8080` (`/net/open|send|recv|resolve` и `ws /net/udp`).
  Vercel UDP не держит — для опубликованной ссылки нужен отдельный
  `node tools/udp-relay.mjs` и `VITE_UDP_RELAY`.
- Recv в игровом цикле — очередь WebSocket (без sync XHR каждый кадр).
  Блокирующие циклы (`g_Net_Connect`, скачивание карты) делают HTTP long-poll.
- `ProcessLoading` **не** крутит `sys_Delay` на загрузке MAP01 — из-за этого
  Play зависал. Yield только если уже есть `NetHost`.
- Хостинг из браузера и LAN-broadcast сознательно не делались.

## 2026-08-29

### Исправлено — текстуры

- Стены и пол MAP01 больше не чёрные прямоугольники: WebGL по умолчанию
  `CLAMP_TO_EDGE`, а движок ждёт OpenGL-`REPEAT` (`e_DrawFill` с UV > 1).
  На WebGL2 wrap = `REPEAT`; на WebGL1 NPOT остаётся clamp.
- Спрайты и HUD больше не magenta-пятна: непрозрачный `(255,0,255)` на
  upload становится прозрачным, шейдер дополнительно discard'ает колоркей.
- Пиксели копируются из WASM-heap (`slice`) до `texImage2D` — view в
  `WebAssembly.Memory` часть браузеров не принимает.
- Пустой `texImage2D(..., null)` заменён нулевым буфером; WebGL2 internal
  format — `RGBA8`/`RGB8`.
- `GL_CLAMP` мапится в `CLAMP_TO_EDGE`; `glTexParameterf` идёт через тот же
  маппинг, что `glTexParameteri`.

Коммит: [`909ed57f`](https://github.com/dildus1337/d2df-web/commit/909ed57f).

### Исправлено — музыка по опубликованной ссылке

- В Grok-превью XM играл, по задеплоенной ссылке оставались только SFX.
  Причина: `"sideEffects": false` выкидывал ESM-`import` jsxm из production.
- jsxm лежит в `public/game/jsxm/` и грузится классическим `<script>` после
  Play. Бандлер его больше не видит.

Коммит: [`5ad82082`](https://github.com/dildus1337/d2df-web/commit/5ad82082).

### Добавлено — звук и музыка

- Драйвер `USE_WEBSOUND`: Pascal-трамплин `e_sound_web.inc` → WASM-модуль
  `snd` → `webaudio.ts`.
- WAV (SFX) — синхронный PCM; OGG/MP3 — `decodeAudioData`; XM (меню и карты,
  MAP01 «ПРОСТОТА») — jsxm.
- `AudioContext` создаётся и `resume()` в клике Play, иначе autoplay policy
  глушит всё.
- MIDI (`MThd`) по-прежнему молчит (нет soundfont).

Коммит: [`6d7495a5`](https://github.com/dildus1337/d2df-web/commit/6d7495a5).

### Документация

- [WEB-PORT.md](WEB-PORT.md) — пошаговый гайд порта (сборка FPC wasm32-wasip1,
  WASI, GLES1, ENet-заглушки, звук, текстуры, грабли).
- Этот changelog.

Коммиты: [`537834c9`](https://github.com/dildus1337/d2df-web/commit/537834c9),
[`b11f48eb`](https://github.com/dildus1337/d2df-web/commit/b11f48eb).

### Добавлено — сам порт

- Оригинальный Doom2D Forever (FreePascal) собран в `wasm32-wasip1` library
  (reactor: `_initialize`, не `_start`).
- JS-хост: WASI preview1 + in-memory FS, GLES1 на WebGL2, игровой цикл rAF.
- Кампания стартует на `megawads/DOOM2D.WAD:\MAP01`.
- Управление: A/D ходьба, W/S взгляд, Space прыжок, H огонь, J использовать,
  Esc меню. Сенсорные кнопки на мобильном.

Коммит: [`8cbe7dcf`](https://github.com/dildus1337/d2df-web/commit/8cbe7dcf).
