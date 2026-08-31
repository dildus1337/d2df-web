# Порт Doom2D Forever в браузер (WebAssembly)

Это не клон и не «Rembo». В браузере крутится **оригинальный движок Doom2D Forever**
(FreePascal / SDL2 / OpenGL), скомпилированный в `wasm32-wasip1`. JavaScript только
хостит WASM: файловая система, GLES1 поверх WebGL, Web Audio и игровой цикл.

Документ фиксирует **что было сделано, зачем, какими инструментами**, и даёт
**пошаговое руководство**, по которому человек может повторить порт самостоятельно.

История изменений: [changelog.md](changelog.md). Оба файла обновляются вместе
с кодом — см. [AGENTS.project.md](AGENTS.project.md).

Исходники движка: [vendor/Doom2D-Forever](vendor/Doom2D-Forever) (GPL-3).
Готовый модуль: [public/game/Doom2DF.wasm](public/game/Doom2DF.wasm) (~8.2 МБ).
Официальные WAD: [public/game/](public/game/) (~26 МБ данных).

---

## 1. Зачем именно так

Doom2D Forever — модульный движок. Уже есть сменные драйверы:

| Слой | Существующие варианты | Что добавлено для веба |
|------|------------------------|-------------------------|
| Система (окно, время, ввод) | `USE_SDL`, `USE_SDL2`, `USE_SYSSTUB` | `USE_WEB` → [src/game/web/system.inc](vendor/Doom2D-Forever/src/game/web/system.inc) |
| Рендер | `USE_OPENGL`, `USE_GLES1`, `USE_GLSTUB` | `USE_GLWEB` → [src/nogl/noGLWEB.inc](vendor/Doom2D-Forever/src/nogl/noGLWEB.inc) |
| Ввод | SDL2 scancodes / stub IK_* | stub IK_* (`e_input_stub.inc`) |
| Звук | FMOD / OpenAL / SDL_mixer | `USE_WEBSOUND` → [e_sound_web.inc](vendor/Doom2D-Forever/src/engine/e_sound_web.inc) + [webaudio.ts](src/game/webaudio.ts) |
| Сеть | ENet (нативный `.so`/`.dll`) | `g_net.pas` + JS ENet 1.3 + UDP-relay; Pulse не открывает сессию в одиночке |

Игра рисует immediate-mode OpenGL (`glBegin(GL_QUADS)` / `glVertex2f` / `glEnd`).
WebGL этого не умеет. Паскалевский слой `noGLWEB` собирает квады в vertex arrays
и вызывает GLES1-подобные импорты (`glDrawArrays`). JS-слой [src/game/gles1.ts](src/game/gles1.ts)
переводит их в WebGL 1/2 шейдер.

Писать игру заново незачем: вся физика, карты, монстры, HUD, консоль — уже в Pascal.

---

## 2. Архитектура

```
┌─────────────────────────────────────────────────────────────────┐
│  Браузер (React + <canvas>)                                     │
│  src/game/game-view.tsx  — оверлей Play, масштабирование        │
│  src/game/touch-pad.tsx  — сенсорные кнопки (мобильный)         │
└──────────────┬──────────────────────────────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────────────────┐
│  JS-хост  src/game/engine.ts                                    │
│                                                                 │
│  1. fetch /game/manifest.json + WAD + Doom2DF.wasm              │
│  2. WasiFs.putFile(...)  — in-memory VFS                        │
│  3. WebAssembly.instantiate(imports: wasi + gl + web + snd + enet)│
│  4. exports._initialize()     ← reactor, не _start              │
│  5. exports.D2DF_Start()      ← Main + StartSingle(MAP01)       │
│  6. requestAnimationFrame → D2DF_Tick()                         │
│  7. keydown → D2DF_Key(IK_*, down)                              │
└──────────────┬──────────────────────────────────────────────────┘
               │ imports                          ▲ exports
               ▼                                  │
│ enet (ENet 1.3 client)   │    └─────────────────────────────────┘
└──────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────────────────┐
│  FreePascal  wasm32-wasip1  library Doom2DF                     │
│  -dUSE_WEB -dUSE_WEBSOUND                                       │
│  Main → PerformExecution → g_Game_StartSingle(DOOM2D.WAD:\MAP01)│
│  каждый кадр: ProcessMessage() = Update + Draw                  │
└─────────────────────────────────────────────────────────────────┘
```

Цепочка ввода (без неё A/D не двигают игрока):

```
keydown KeyA
  → engine.ts D2DF_Key(IK_A=82, 1)
    → WebKey → e_KeyUpDown + g_Console_ProcessBind
      → консольная команда +p1_moveleft
        → gPlayerAction[0, ACTION_MOVELEFT]
          → TPlayer.Run(D_LEFT)
```

Бинды по умолчанию (`g_Console_ResetBinds`): A/D ходьба, W/S взгляд, Space прыжок,
H огонь, J использовать, Esc меню.

---

## 3. Инструменты

| Инструмент | Зачем |
|------------|--------|
| **FPC 3.3.1 trunk** (`ppcrosswasm32`) | Кросс-компилятор `wasm32-wasip1`. В 3.2.2 цели WASM нет. |
| **FPC 3.2.2 native** (`ppcx64`) | Бутстрап, чтобы собрать trunk. |
| **LLVM `wasm-ld` / lld** (опционально) | Внешний линкер. Сборка игры идёт **внутренним** линкером FPC (`-XX- -Xs-`). |
| **Python 3** | Патчи Pascal **только** в `latin-1`/`cp1251`. UTF-8 `search_replace` портит кириллические комментарии. |
| **Git** | Клонировать D2DF и FPC. Смотреть дифф патчей. |
| **Официальный Windows-билд D2DF** | `data/`, `maps/`, `wads/` — без них движок стартует, но «Model Doomer not found». |
| **Браузер с WebGL2** | VAO обязателен: WebGL2 без `createVertexArray` + `bindVertexArray` рисует чёрный кадр. |
| **`wasm-objdump` / парсер секций** | Проверить импорты/экспорты после линковки. |

Целевой триплет:

```
CPU = wasm32
OS  = wasip1          # WASI preview1, не emscripten, не wasi-threads
тип = library         # reactor: точка входа _initialize, не _start
```

Почему `library`, а не `program`: `program` линкуется как WASI command (`_start`
один раз и выходит). Браузеру нужен **reactor**: инициализация юнитов, затем
повторные вызовы `D2DF_Tick` из `requestAnimationFrame`.

---

## 4. Все изменения в движке

Источники в CP1251 (ANSI 1251). Патчить так:

```python
from pathlib import Path
p = Path("src/game/g_main.pas")
t = p.read_text(encoding="latin-1")
t = t.replace(old, new)          # old/new — чистый ASCII
p.write_text(t, encoding="latin-1")
```

Никогда не открывать эти файлы как UTF-8 и не сохранять обратно.

Ниже — **каждый** затронутый файл и причина.

### 4.1 Новые файлы

#### `src/shared/a_modes.inc` — дефайны `USE_WEB` / `USE_GLWEB`

```pascal
{$IFDEF USE_WEB}
  {$DEFINE USE_GLWEB}
  {$DEFINE USE_WEBSOUND}
  {$UNDEF USE_SDL}
  {$UNDEF USE_SDL2}
  {$UNDEF USE_SYSSTUB}
  {$UNDEF USE_OPENGL}
  {$UNDEF USE_GLES1}
  {$UNDEF USE_GLSTUB}
  {$UNDEF ENABLE_HOLMES}
  {$UNDEF USE_MINIUPNPC}
  {$UNDEF USE_SOUNDSTUB}
  {$UNDEF USE_SDLMIXER}
  {$UNDEF USE_FMOD}
  {$UNDEF USE_OPENAL}
{$ENDIF}
```

Плюс проверки «ровно один системный драйвер», «ровно один рендер-драйвер» и
«ровно один звуковой драйвер», чтобы `USE_GLWEB` / `USE_WEBSOUND` не конфликтовали
с GLES1/GL/STUB и FMOD/OpenAL/SDL_mixer.

Зачем: один флаг `-dUSE_WEB` выключает SDL, OpenGL desktop, Holmes, miniupnpc и
нативные звуковые бэкенды, но **включает** `ENABLE_SOUND` через `USE_WEBSOUND`.

#### `src/nogl/noGLWEB.inc` — GLES1-импорты + эмуляция `glBegin`

По образцу существующего `noGLES1.inc` (Android), но без SDL_GL_GetProcAddress.

- Все `es_gl*` объявлены как `cdecl; external 'gl' name 'gl…'`.
  Модуль импорта WASM — строка `'gl'`. JS обязан предоставить ровно эти имена.
- `glBegin` / `glVertex2f` / `glColor4ub` / `glTexCoord2f` / `glEnd` копят массивы.
- Квады на лету режутся в треугольники (повтор вершин 0 и 2 при 4-й вершине):

```pascal
if (cmds.mode = GL_QUADS) and (i div vpx mod 4 = 3) then
begin
  { скопировать v0 и v2, затем добавить v3 → два треугольника }
end;
```

- `glEnd` вызывает `glVertexPointer` + `glDrawArrays(GL_TRIANGLES, …)`.
- `nogl_Init` / `nogl_Quit` — обычные процедуры, **не** `procedure variable`.
  В `noGLES1` там указатели на функции SDL; для веба это не компилируется
  (`var procedure` / «can't take address of nogl_Quit»).
- `glGetString` возвращает фейковые `GL_OES_framebuffer_object` и `GL_OES_texture_npot`,
  чтобы движок не включал эмуляцию NPOT и FBO.

#### `src/game/web/system.inc` — системный драйвер

Аналог `sdl2/system.inc`, но без SDL.

| Функция | Поведение |
|---------|-----------|
| `sys_GetTicks` | `web.now_ms()` — **Int64**, JS обязан вернуть `bigint` |
| `sys_SetDisplayMode` | пишет `gScreenWidth/Height`, зовёт `web.set_size`, `nogl_Init` |
| `sys_Delay` / `Yield` | пустые: спить в WASM нельзя, кадр крутит JS |
| `sys_HandleEvents` | только очередь символов для консоли/чата |
| `WebTick` | `ProcessMessage()` — один кадр Update+Draw |
| `WebKey` | `e_KeyUpDown` + **`g_Console_ProcessBind`** |
| `WebPlayerX/VelX` | `gPlayer1.GameX` / `GameVelX` для QA-пробы управления |

Без `g_Console_ProcessBind` клавиши попадают в `InputBuffer`, но консольные
бинды `+p1_moveleft` не срабатывают. Игрок стоит на месте. SDL так и делает
(`HandleKeyboard` → `g_Console_ProcessBind`). Сначала `WebKey` звал только
`KeyPress` (GUI) — это была ошибка.

Внешние импорты модуля `'web'`:

```pascal
function web_now_ms: Int64; cdecl; external 'web' name 'now_ms';
procedure web_set_size(w, h: Integer); cdecl; external 'web' name 'set_size';
```

`web_log` объявлен, но не используется — линкер его не импортирует. Не добавляйте
мёртвые `external`, если не готовы реализовать их в JS: недостающий импорт =
`LinkError` при `instantiate`.

#### `src/game/web/touch.inc`

Заглушка: `g_touch_enabled := False`. Экранные кнопки живут в DOM, не в GL HUD.

### 4.2 Патчи существующих файлов

#### `src/game/Doom2DF.lpr` — `library` + экспорты

```pascal
{$IF DEFINED(ANDROID) OR DEFINED(USE_WEB)} library {$ELSE} program {$ENDIF} Doom2DF;
```

Экспорты с **публичным алиасом** (иначе FPC манглит имя и JS его не видит):

```pascal
procedure D2DF_Tick; cdecl; [public, alias: 'D2DF_Tick'];
begin
  WebTick();
end;
{ аналогично D2DF_Key, D2DF_Char, D2DF_Resize, D2DF_PlayerX, D2DF_PlayerVelX }

procedure D2DF_Start; cdecl; [public, alias: 'D2DF_Start'];
begin
  Main();
{$IFDEF USE_WEB}
  Exit;          { не идти в «Shutdown with no errors» }
{$ENDIF}
  ...
finally
{$IFNDEF USE_WEB}
  e_DeinitLog(); { на WEB финализация убивает лог и зовёт sys_Final }
{$ENDIF}
end;

exports
  D2DF_Start, D2DF_Tick, D2DF_Key, D2DF_Char, D2DF_Resize, D2DF_PlayerX, D2DF_PlayerVelX;

begin
  { только initialization юнитов; JS сам зовёт D2DF_Start после instantiate }
end.
```

Почему `Exit` после `Main`: `Main` на WEB сам возвращается из `PerformExecution`
после автостарта карты. Без `Exit` код шёл в shutdown и `e_DeinitLog`.

`cthreads` на `CPUWASM32` нет — обёрнут в `UNIX AND NOT CPUWASM32`.

Нельзя вкладывать `D2DF_Tick` внутрь `D2DF_Start` как nested procedure:
вложенные процедуры не экспортируются.

#### `src/game/g_main.pas`

1. `GetBinaryPath` на WEB всегда `'/'`. Иначе Pascal берёт `ParamStr(0)` =
   `Doom2DF` без каталога, и все пути (`data/`, `maps/`) ломаются.
2. `BaseUnix` / `fpReadLink` недоступны на WASM — `LINUX AND NOT CPUWASM32`.
3. **Не вызывать `e_InitWritelnDriver`**. Он делает `Rewrite(output)` →
   `call_indirect` на `TextRec.OpenFunc` с несовместимой сигнатурой →
   `RuntimeError: function signature mismatch` ещё до `D2DF_Start`.
4. После `PerformExecution` — `Exit`, чтобы не звать `sys_Final`.

#### `src/game/g_window.pas`

1. `ProcessMessage` вынесен в `interface` (нужен `WebTick`).
2. На WEB нет настоящего GL, NPOT/FBO выключены явно.
3. Главный цикл заменён на автостарт и возврат:

```pascal
{$IFDEF USE_WEB}
  if not gGameOn then
    g_Game_StartSingle(gDefaultMegawadStart, False, 1);
    { = 'megawads/DOOM2D.WAD:\MAP01' }
  Result := 0;
  Exit;
{$ENDIF}
repeat until ProcessMessage();   { обычный десктопный цикл }
```

JS дальше сам дергает `ProcessMessage` через `D2DF_Tick`.

4. После блокирующего `g_Game_StartClient` (секунды handshake + WAD)
   `Time_Delta` равен всей этой паузе. Без сброса `ProcessMessage` делает
   `t := Time_Delta div UPS_INTERVAL` сотни `Update()` в одном Tick —
   каждый шлёт позицию sync HTTP, rAF стоит, карта замирает (игрок висит
   на лифте). На WEB: `ResetTimer()` сразу после
   `NET: Connection successful`, и `if t > 4 then t := 4`.

#### `src/game/g_system.pas` / `g_touch.pas`

Подключение инклудов по аналогии с SDL:

```pascal
{$IFDEF USE_WEB}
  {$INCLUDE ./web/system.inc}
{$ENDIF}
```

#### `src/engine/e_input.pas`

```pascal
{$IF DEFINED(USE_SYSSTUB) OR DEFINED(USE_SDL) OR DEFINED(USE_WEB)}
  {$I e_input_stub.inc}   { IK_A=82 … IK_Z=107, IK_SPACE=18, IK_ESCAPE=1 }
```

Не SDL2 scancodes. JS-таблица в [src/game/keys.ts](src/game/keys.ts) обязана
совпадать с `e_input_stub.inc` один в один.

#### `src/nogl/noGL.pas` + `noGLuses.inc`

```pascal
{$IFDEF USE_GLWEB}
  {$I noGLWEB.inc}
{$ENDIF}

{$IF DEFINED(USE_GLES1) OR DEFINED(USE_GLSTUB) OR DEFINED(USE_GLWEB)}
  noGL in '../nogl/noGL.pas',
```

#### `src/game/g_options.pas`

```pascal
{$IFDEF USE_WEB}
  gAskLanguage := False;
{$ENDIF}
```

Иначе при старте всплывает GUI выбора языка, и `StartSingle` не доходит до карты.

#### `src/game/g_console.pas`

Юнит `Keyboard` (raw TTY) есть только в HEADLESS-сервере. На WASM его нет
в RTL. Обёрнут в `{$IFDEF HEADLESS}`.

#### `src/shared/utils.pas` — заглушка `formatstrf`

Вложенный C-printf форматтер даёт **ICE 2021091801** на wasm32. WEB-ветка —
плоский `IntToStr`/`FloatToStr`. Логи чуть беднее, зато компилируется.

#### `src/shared/envvars.pas`

`setenv` из libc на WASI нет. Заглушка `Result := 0`.

#### `src/lib/enet/enet.pp` и `src/lib/enet/ENet-Pascal/enet.pp`

Два слоя. Без обоих линкер либо требует `libenet`, либо падает на `WinSock2`/`BaseUnix`.

**Обёртка** `src/lib/enet/enet.pp` — макрос конвенции вызова. На десктопе это
`cdecl; external` (линковка с нативной библиотекой). На WEB — только `cdecl`,
тела берутся из юнита ниже:

```pascal
{$IFDEF USE_WEB}
  {$DEFINE libraryENet := cdecl}   { без `external` — не линковать libenet }
{$ENDIF}
```

**Сам биндинг** `src/lib/enet/ENet-Pascal/enet.pp` (сабмодуль) —

1. `uses` без `WinSock2` / `BaseUnix, Sockets`.
2. `ENetSocketSet = cint` вместо `TFDSet`.
3. Байт-своп через `NtoBE` / `BEtoN`.
4. `ENET_SOCKETSET_*` — no-op.
5. Тела `enet_*` под `{$IFDEF USE_WEB}`: выделяют настоящие `ENetHost` /
   `ENetPeer` / `ENetPacket` в куче WASM (`GetMem`) и зовут импорты модуля
   `enet`. `g_net.pas` читает `event.kind/peer/packet`, `packet^.data`,
   `peer^.address` — поэтому это не «ручки», а реальные записи.

Готовый файл: [tools/patches/ENet-Pascal-enet.pp](tools/patches/ENet-Pascal-enet.pp)
(скопировать в сабмодуль перед сборкой). Задержка в loading-цикле и Pulse:
[tools/patches/g_window-web-delay.patch](tools/patches/g_window-web-delay.patch).

**Не открывать UDP-релей в `host_create`.** `g_Net_Slist_Pulse` зовётся каждый
`g_Game_Update`. Если `mlist` пуст, старый код падал сквозь `if length=0` в
`enet_host_create`, а на следующем тике `enet_host_destroy` — бесконечный
create/destroy. JS `host_create` делал sync `POST /net/open`, destroy —
`POST /net/close`. Через превью-прокси это зависало Play (~десятки XHR на
кадр). Исправление:

1. Pascal `g_netmaster.pas`: при пустом `mlist` всегда `exit` (не создавать host).
2. JS: `host_create` / `socket_create` только выделяют сокет. `sock.open()` —
   из `send()` и `recv(wait>0)` (коннект / скачивание карты). `close()` —
   `fetch(..., keepalive)`, не sync XHR.
3. `recv(0)` по-прежнему только очередь WebSocket.

**WS не создаёт вторую UDP-сессию.** Раньше `onWs` всегда делал `createSession()`:
CONNECT уходил с HTTP-сокета, ответ VERIFY — на другой порт. Мастер «молчал»,
список серверов: «Could not connect to masterserver.» Теперь WS цепляется к
уже открытой HTTP-сессии (`/net/udp?id=N` и hello `{v:1,id}`). **После join
`send()` идёт по WebSocket** (позиция каждый тик; sync `POST /net/send`
через превью-прокси замораживает карту). HTTP send — пока сокет не OPEN
(первый CONNECT / скачивание, JS-поток занят). `recv(wait>0)` не затирает
очередь. IP мастеров
`dfms.doom2d.org` / `dfms2.doom2d.org` зашиты, если DNS/resolve недоступен.
LAN-scan (`CheckLocalServers`) на WEB выключен — 500 мс спин без UDP.

#### Мультиплеер: JS ENet 1.3 + UDP-релей

Браузер не шлёт UDP. Нативный сервер D2DF говорит только ENet 1.3.17 / порт
25666 / `connect data = 188`. Значит:

```
WASM g_net.pas  →  Pascal enet_*  →  JS src/game/enet.ts
                                        │
                                        │  датаграммы ENet 1.3
                                        ▼
                              HTTP/WS  /net/*  (этот же origin в превью)
                                        │
                                        ▼
                              tools/udp-relay.mjs  (один UDP-сокет на сессию)
                                        │
                                        ▼
                              dfms.doom2d.org:25665 / игровой :25666
```

Посредник **не** переводит игровой протокол: он тупо таскает датаграммы.
Сервер видит обычный ENet-клиент с IP релея.

Протокол релея (кадр):

```
SEND  [0xDF][0x01][0x01][host u32 BE][port u16 BE][len u16 BE][payload]
RECV  [0xDF][0x01][0x03][host u32 BE][port u16 BE][len u16 BE][payload]
CLOSE [0xDF][0x01][0x02]
```

HTTP: `POST /net/open`, `POST /net/send/:id`, `GET /net/recv/:id?wait=ms`,
`GET /net/resolve?host=`, `POST /net/close/:id`. WS `/net/udp?id=` — приём
в rAF и **send в игре** (после OPEN). Пока сокет CONNECTING, send падает
в HTTP: Pascal в `g_Net_Connect` / скачивании карты не отдаёт event loop.
Masterserver и загрузка карты используют только HTTP long-poll: WS не
создаётся в blocking-режиме и не конкурирует с sync XHR. WS подключается при
переходе ENet в игровой rAF-цикл (`timeout=0`). Relay доставляет пакет только
в активный WS, а в HTTP-очередь кладёт его только при недоступном WS или
активном HTTP-poll, поэтому один пакет не дублируется между транспортами.
Закрытие WS не убивает HTTP-сессию.

**CONNECT без sent-time.** ENet допускает необязательный timestamp в заголовке,
но D2DF masterserver отвечает только на initial CONNECT без этого флага.
`flushPeer()` поэтому убирает `HDR_SENT_TIME` для состояния CONNECTING и
возвращает его после handshake.

Dev: Vite-плагин [scripts/udp-relay-plugin.mjs](scripts/udp-relay-plugin.mjs)
вешает релей на `:8080`. Прод (Vercel): serverless UDP не умеет, запускайте
`node tools/udp-relay.mjs` (PORT=8088) и `VITE_UDP_RELAY=https://relay...`.

В игре: Esc → меню → Network. Список серверов идёт на `dfms.doom2d.org:25665`
тем же ENet. Хостинг из браузера и LAN-broadcast не делались.

Join: после `NET_MSG_INFO` (WadName, Map, MD5) клиент ищет тот же файл
в `/maps` по MD5 **до** скачивания. Smolensk DM = `CTF2_NFK.dfz`
(`be4b1435a99614a7a91edf75db9b40de`) уже в комплекте. Канал 11
(`NET_CHAN_DOWNLOAD`) нужен только если локального WAD нет.

Повторить порт без тел `enet_*` нельзя: после снятия `external` компилятор
требует implementation каждого `enet_*`. Не забудьте патч **сабмодуля**
`ENet-Pascal`, не только обёртки.

#### `src/lib/vampimg/ImagingUtility.pas`

`BaseUnix` / `GetTimeOfDay` нет на WASM:

```pascal
{$ELSEIF Defined(CPUWASM32) OR Defined(USE_WEB)}
function GetTimeMicroseconds: Int64;
begin
  Result := Int64(GetTickCount64()) * 1000;
end;
```

#### `src/lib/vampimg/ImagingOptions.inc`

`USE_ASM` только при `CPUX86`. На wasm32 ассемблерные копипасты x86 — ошибка
компиляции.

#### `src/engine/e_sound.pas` + `src/engine/e_sound_web.inc`

Новый драйвер рядом с FMOD/OpenAL/SDL_mixer/stub:

```pascal
{$ELSEIF DEFINED(USE_WEBSOUND)}
  {$I e_sound_web.inc}
```

`e_sound_web.inc` — тонкий трамплин. Все `e_LoadSoundMem` / `e_PlaySound*` /
`TBasicSound.RawPlay` зовут WASM-импорты модуля `snd` (`cdecl; external 'snd'`).
Декодирование и микшер живут в JS. Буфер из WAD копируется в JS сразу, затем
Pascal делает `FreeMem` — WASM-память можно освобождать.

Сигнатуры (wasm types):

| импорт | тип |
|--------|-----|
| `init` | `() -> i32` |
| `load` | `(id, ptr, len, isMusic, loop: i32) -> i32` |
| `play` | `(id: i32, pan: f32, volume: f32, posMs: i32, loop: i32) -> i32` |
| `stop` / `pause` / `set_volume` / `set_pan` / `mute` / `set_position` | канал `i32` |
| `nrefs` | `(id: i32) -> i32` — сколько голосов звука ещё играет (`gMaxSimSounds`) |
| `update` | сбор закончившихся каналов каждый кадр из `e_SoundUpdate` |

`Single` в FPC wasm32 — это `f32` (`0x7d`), не i32.

---

## 5. JS-хост (то, чего в Pascal нет)

Всё лежит в [src/game/](src/game/).

| Файл | Роль |
|------|------|
| [wasi.ts](src/game/wasi.ts) | WASI preview1 + in-memory FS |
| [gles1.ts](src/game/gles1.ts) | GLES1 фиксированный пайплайн → WebGL |
| [webaudio.ts](src/game/webaudio.ts) | модуль импорта `snd`: WAV / OGG / MP3 / XM |
| [xm-player.ts](src/game/xm-player.ts) | обёртка jsxm (FastTracker 2) |
| [engine.ts](src/game/engine.ts) | загрузка, instantiate, rAF, ввод, проба A/D, unlock AudioContext |
| [keys.ts](src/game/keys.ts) | `event.code` → `IK_*` |
| [game-view.tsx](src/game/game-view.tsx) | Play-оверлей (жест → `audio.unlock()`), CSS-скейл канваса |
| [touch-pad.tsx](src/game/touch-pad.tsx) | кнопки A/D/W/S/Space/H/J/Esc |

### 5.1 WASI (`wasi.ts`) — критичные детали

FPC RTL для wasip1 вызывает preview1, не «Node WASI». Свой слой обязателен:
в браузере нет `WASI` из Node, и preopen должен быть `/` с файлами в памяти.

- **preopen fd=3 → `/`**. FPC ищет `data/`, `maps/` от корня.
- **пути case-insensitive** (`Map` ключ = `toLowerCase()`). Открытие
  `doomer.wad` находит `Doomer.WAD`.
- **`fd_readdir` отдаёт имена в lower-case.** `FindFirst('/data/models/*.wad')`
  в SysUtils использует **регистрозависимый** `FNMatch`. Маска `*.wad`,
  файл `Doomer.WAD` — не совпадает. После lower-case листинга имя становится
  `doomer.wad`, маска срабатывает, `path_open` находит файл по CI-ключу.
  Без этого: `no player models found` / `Can't create player #1`, чёрный кадр
  при 70k draw-call'ах (рисуется пустой мир).
- **filestat = 64 байта**, раскладка preview1:

```
dev u64 @0 | ino u64 @8 | filetype u8 @16 | nlink u64 @24 | size u64 @32
| atim u64 @40 | mtim u64 @48 | ctim u64 @56
```

  Неправильный оффсет `size` → нулевая длина WAD → «can't parse».
- **`fd_readdir` dirent** (FPC): `next u64`, `ino u64`, `namlen u32`,
  `type u8`, имя сразу после 24 байт. Cookie = индекс+1.
- i64-аргументы (`clock_time_get`, `fd_seek`) приходят как `bigint | number`.
  Всегда через `BigInt(...)`.
- stdout → `logs[]` + `console.info('[d2df]', line)`. Кодировка лога — latin-1.

### 5.2 GLES1 и текстуры (`gles1.ts`)

- Один шейдер: `u_mvp * vec4(a_pos,0,1)`, цвет × текстура, alpha-test через
  `discard` (`GL_GREATER` / `GEQUAL` / `NOTEQUAL`).
- Стек матриц MODELVIEW/PROJECTION, `glOrthof` как в GLES1 (column-major).
- Client arrays: читает `Float32Array` из WASM-памяти по pointer+stride.
  Невыровненный pointer → ручной `DataView.getFloat32` (иначе RangeError).
- **WebGL2 + VAO.** Без `createVertexArray()`/`bindVertexArray()` атрибуты
  не привязаны к default VAO, `drawArrays` молча рисует ничего.
- FBO-импорты — заглушки, статус всегда `FRAMEBUFFER_COMPLETE`. Игра
  стартует с `--no-fbo`.
- `UNPACK_ALIGNMENT = 1` — спрайты не кратны 4.
- `UNPACK_PREMULTIPLY_ALPHA_WEBGL = 0`.

#### Пайплайн загрузки (Pascal → GPU)

`LoadTextureImg` (`e_texture.pas`) всегда собирает **RGBA**:

```
GetPixel32(img, x, y)  →  TColor32Rec (в памяти B,G,R,A)
пишет clr.r, clr.g, clr.b, clr.a
Y сэмплируется height-1 downto 0 (ещё один вертикальный flip)
CreateTexture → glTexImage2D(..., nil) + glTexSubImage2D(..., pData)
```

На WEB `glLegacyNPOT := False` (`g_window.pas`): размер GPU-текстуры = размеру
картинки, UV `u=v=1`. Паддинг до степени двойки не делается.

Что лежит в WAD:

| пакет | формат | альфа | типичное |
|-------|--------|-------|----------|
| `data/game.WAD` TEXTURES/FONTS/WEAPONS | TGA 32-bit (`desc=8`) | настоящая, A=0 у дыр | спрайты, HUD, шрифты |
| `wads/standart.WAD` D2DTEXTURES/STDTEXTURES | TGA 24-bit | нет, GetPixel32 ставит A=255 | стены/пол MAP01 |
| `data/models/Doomer.WAD` | TGA 32-bit + PNG | альфа | игрок; маска — отдельная текстура, красится `e_Colors` |

Официальные ассеты **почти не используют magenta в RGB**. Исторический колоркей
Doom2D `(255,0,255)` всё равно обрабатывается: на upload непрозрачный magenta
становится A=0, шейдер дополнительно `discard` такие тексели (только если
`GL_TEXTURE_2D` включён — незатекстуренные fill-quad'ы «нет текстуры»
остаются видны).

`e_BeginRender` включает `GL_ALPHA_TEST` + `GL_GREATER 0.0`. JS трекает enable:
без флага тест в шейдере не применяется.

#### Три бага, из-за которых MAP01 был magenta + чёрные плитки

1. **Wrap.** Десктопный OpenGL 1.x по умолчанию `GL_REPEAT`. WebGL — `CLAMP_TO_EDGE`.
   `CreateTexture` wrap не ставит. `e_DrawFill` для панелей с `width==glwidth`
   (на WEB всегда) рисует **один** квад с целочисленными UV `(0, YCount)…(XCount, 0)`.
   При `XCount>1` CLAMP растягивает крайний пиксель на всю панель → чёрные
   прямоугольники там, где край текстуры тёмный. На WebGL2 default wrap =
   `REPEAT`. На WebGL1 NPOT+REPEAT = incomplete texture (тоже чёрное), поэтому
   там остаётся `CLAMP_TO_EDGE`.
2. **Копия из WASM-heap.** `new Uint8Array(memory.buffer, ptr, n)` в части
   браузеров WebGL не принимает (или отваливается, когда memory выросла и
   старый `ArrayBuffer` detached). Нужен `heap.slice(ptr, ptr+n)` — отдельный
   буфер — **до** `texImage2D` / `texSubImage2D`. Указатель как `ptr >>> 0`
   (i32 приходит со знаком).
3. **Пустой `texImage2D(..., null)`.** CreateTexture сначала аллоцирует пустую
   текстуру, потом `texSubImage2D`. `null` на части реализаций оставляет
   incomplete/мусор. JS заливает нулями того же формата. WebGL2 internal
   format — sized `RGBA8`/`RGB8`, не unsized `RGBA`.

Дополнительно: `GL_CLAMP` (`0x2900`) WebGL не знает — мапится в
`CLAMP_TO_EDGE`. `glTexParameterf` для wrap/filter идёт через тот же маппинг,
что и `glTexParameteri` (иначе `GL_REPEAT` как float `10497.0` на pname
filter даёт `INVALID_ENUM`).

Проверка: после Play `__d2df.tex()` → `{ uploads, keyed, errors, lastError }`.
На MAP01: uploads ≈ 3700, errors = 0, magenta-пикселей на канвасе = 0.

#### Отрисовка квадов

`noGLWEB.inc` режет `GL_QUADS` в два треугольника **на стороне Pascal**
(повтор v0 и v2 при 4-й вершине). `glTexCoord2f` и `glVertex2i` вызываются
парами; оба массива проходят через тот же `AddFloatX`, индексы 1:1.
`drawTxQuad`: UV `(0,v)` вверху слева, `(0,0)` внизу слева — вместе с
Y-flip в `LoadTextureImg` картинка стоит правильно.

### 5.3 Движок (`engine.ts`)

Аргументы процесса (WASI `args_get`), как у Windows-клиента:

```
Doom2DF --like-win --rw-dir / --con-stdout --no-fbo
```

`--like-win` — пути в стиле Windows-раскладки (`data/`, `maps/`, `wads/`).
`--rw-dir /` — писать сейвы/логи в корень VFS.
`--con-stdout` — консольные сообщения в stdout (видны в DevTools).
`--no-fbo` — не создавать offscreen framebuffer.

Порядок:

1. Скачать `manifest.json`, все файлы параллельно (6 воркеров), WASM.
2. `wasi.putFile('/'+path, bytes)`.
3. `instantiate({ wasi_snapshot_preview1, gl, web, snd })`.
4. Обёртка импортов: `web.now_ms` **всегда** возвращает `bigint`
   (`i64` ABI). Обычный `number` → trap.
5. `_initialize()` — initialization всех Pascal-юнитов.
6. По клику Play **синхронно в том же жесте**:
   `await audio.unlock()` (`new AudioContext()` + `resume()`), затем
   `D2DF_Start()`. Init грузит WAV/OGG/XM и сразу зовёт `gMusic.Play()`.
   Без unlock в жесте браузер глушит звук (autoplay policy).
7. rAF → `D2DF_Tick()` (внутри `e_SoundUpdate` → `snd.update`).
8. `window.__controlsTest = { getYaw, getSpeed, setKeys }` —
   проба A=влево / D=вправо. Для 2D `getYaw = -playerX`, чтобы
   канонический тест «A увеличивает yaw» выполнялся.
9. `window.__d2df.audio()` — счётчики loads/plays и лог `[snd]`.
   `window.__d2df.tex()` — uploads / keyed / GL errors после загрузки текстур.

### 5.4 Звук (`webaudio.ts` + jsxm)

Форматы в WAD:

| magic | что | как играем |
|-------|-----|------------|
| `RIFF....WAVE` | SFX (в основном PCM 8-bit 11025 Hz mono) | синхронный парсер → `AudioBufferSourceNode` |
| `OggS` | ROUNDMUS, огнемёт | `decodeAudioData` (очередь play, если ещё не готово) |
| `ID3` / MPEG frame | редкие MP3 в пакетах | тот же `decodeAudioData` |
| `Extended Module: ` | музыка меню и карт (D2DMUS в `standart.WAD`) | jsxm (FastTracker 2, MIT) |
| `MThd` | MIDI (редкие карты) | молчит — нет soundfont |

На MAP01 музыка — XM «ПРОСТОТА» из `standart.WAD` (`D2DMUS`). SFX — WAV из
`game.WAD`. Статистика типичного старта: ~346 loads (сотни WAV, десяток OGG,
несколько XM).

#### AudioContext и жест Play

Браузер глушит звук без user-gesture. В том же клике Play, **до** `D2DF_Start`:

1. `new AudioContext()` + `resume()`
2. `ensureXMPlayer()` — инжект `/game/jsxm/xm.js` + `xmeffects.js`
3. `XMPlayer.init()` цепляет тот же AudioContext
4. только потом Pascal `gMusic.Play()` → `snd.play`

`decodeAudioData` и `createBuffer` без running context бесполезны.

#### Почему в превью была музыка, а по ссылке — только SFX

`package.json` содержит `"sideEffects": false`. Vite в **production** выкидывает
ESM-`import "./vendor/xm.js"`: у файла нет экспортов, бандлер считает его
мёртвым. Dev-сервер (превью справа) модули не трясёт — музыка играет.
Задеплоенный бандл оставлял WAV/OGG (они в `webaudio.ts` с реальными
экспортами) и выкидывал jsxm.

Исправление: jsxm **не бандлится**. Копии лежат в
[public/game/jsxm/](public/game/jsxm/) и грузятся классическим `<script>`
после Play (не strict, не tree-shake). `src/game/vendor/xm.js` — исходник
для справки, runtime его не импортирует.

Если всё же бандлить как ESM: в `xm.js` есть неявный глобал `row = []` —
в strict mode `ReferenceError: row is not defined`. Нужен `var row`.
`createScriptProcessor(4096, 0, 2)` на части браузеров мёртвый — ставить
`(4096, 2, 2)`.

#### Паскалевский трамплин

`e_sound_web.inc` — `cdecl; external 'snd'`. Комментарий вида
`(* ... (snd.*) *)` **закрывается на `*)` внутри `(snd.*)`** — парсер видит
`INTERFACE expected but '.' found`. В `(* *)` нельзя писать `*)`.

`Single` (pan, volume) — wasm `f32`, не i32. Буфер сэмпла копируется в JS
на `snd.load`, затем Pascal `FreeMem`.

Один XM одновременно (как `gMusic`). SFX микшируются параллельно, лимит
`gMaxSimSounds` (по умолчанию 8 на один ID). Pan FMOD `-1..1` →
`StereoPannerNode`. Volume `0..1` → `GainNode`. Дефолт
`gSoundLevel=75`, `gMusicLevel=65`.

---

## 6. Игровые данные

Откуда: официальный Windows-релиз Doom2D Forever (рядом с `Doom2DF.exe`).
В этой сборке он был распакован в `/tmp/d2df-win`. Нужны не exe/dll, а контент:

```
data/game.WAD              # основной пакет (текстуры, звуки, mapdef, ~9 МБ)
data/models/Doomer.WAD     # и прочие модели (.wad / .dfz)
data/lang/                 # необязательно
maps/**                    # включая maps/megawads/Doom2D.WAD  ← кампания
wads/standart.WAD
wads/shrshade.WAD
```

Кладётся в `public/game/` с той же иерархией. `manifest.json`:

```json
{ "files": [ { "path": "data/game.WAD", "size": 9075781 }, ... ] }
```

Генерация манифеста:

```bash
python3 - <<'PY'
import json, os
root = "public/game"
files = []
for dirpath, _, names in os.walk(root):
    for n in names:
        if n in ("manifest.json", "Doom2DF.wasm"): continue
        p = os.path.join(dirpath, n)
        rel = os.path.relpath(p, root).replace("\\", "/")
        files.append({"path": rel, "size": os.path.getsize(p)})
files.sort(key=lambda x: x["path"])
open(os.path.join(root, "manifest.json"), "w").write(json.dumps({"files": files}, indent=2))
PY
```

Пустые каталоги (`data/saves`, `logs`, `stats`) JS создаёт сам через `ensureDir`.

---

## 7. Сборка FPC 3.3.1 `ppcrosswasm32`

Нужен нативный FPC 3.2.2 и исходники trunk.

```bash
# 1) Нативный компилятор (пакет дистрибутива или fpc-3.2.2.x86_64-linux.tar)
#    Пусть ppcx64 лежит в PATH.

# 2) Исходники FPC
git clone --depth 1 https://gitlab.com/freepascal.org/fpc/source.git fpc-src
cd fpc-src

# 3) Нативный проход (получим ppc1 и свежий RTL)
make all FPC=$(which ppcx64) OPT=-O2

# 4) Кросс wasm32-wasip1
make all CPU_TARGET=wasm32 OS_TARGET=wasip1 FPC=$(pwd)/compiler/ppcx64

# Результат:
#   compiler/ppcrosswasm32
#   rtl/units/wasm32-wasip1/*.ppu
```

Проверка:

```bash
./compiler/ppcrosswasm32 -iW -iTP -iTO
# 3.3.1   wasm32   wasip1
```

Пакеты, которых нет в минимальном RTL, но которые тянет D2DF, компилируются
отдельно в каталог `fpc-wasm-units`:

| Юнит | Откуда |
|------|--------|
| `md5` | `packages/hash/src/md5.pp` |
| `paszlib` | `packages/paszlib/src/paszlib.pas` |
| `streamex` | `packages/fcl-base/src/streamex.pp` |
| `dateutils`, `strutils` | `packages/rtl-objpas/src/inc/` |
| `rtti` | `packages/rtl-objpas/src/inc/rtti.pp` (+ `src/wasm32`) |
| `generics.collections` | `packages/rtl-generics/src/` |

Скрипт, который это делает у нас: [tools/build-wasm.sh](tools/build-wasm.sh).

Флаги игры:

```
ppcrosswasm32
  -Twasip1
  -dUSE_WEB
  -dUSE_WEBSOUND
  -Fu <rtl/wasm32-wasip1>
  -Fu <fpc-wasm-units>
  -Fu src/{shared,nogl,engine,game,sfs,lib/enet,lib/vampimg,...}
  -Fi <те же + nogl + vampimg>
  -FE <objdir> -FU <objdir>
  -o public/game/Doom2DF.wasm
  -O1 -Xs- -XX- -n
  -Cs16777216
  src/game/Doom2DF.lpr
```

- `-n` — игнорировать системный `fpc.cfg` (иначе подтянется x86 RTL).
- `-XX- -Xs-` — без smart linking: внутренний wasm-линкер FPC.
- `-Cs16777216` — стек 16 МБ (рекурсия парсера mapdef / Imaging).
- `-O1` — `-O2` на trunk периодически ICE.

### Инкрементальная сборка сломана

Повторный запуск без очистки `.ppu` ловит **ICE 200306067 в `g_gfx.pas`**.
Всегда:

```bash
rm -rf tools/d2df-wasm-build
bash tools/build-wasm.sh
```

Точечно можно удалить только затронутый `.o/.ppu` (например `g_system.*`)
и перелинковать, если вы меняли один инклуд. Любая пересборка `g_gfx` —
полная чистка.

После линковки проверьте экспорты: `memory`, `_initialize`, `D2DF_*`.
Импорты: `gl.*` (55), `wasi_snapshot_preview1.*` (28), `web.now_ms`, `web.set_size`.

---

## 8. Пошаговое руководство (повторить с нуля)

Рабочая директория ниже — `~/d2df-web`. Подставьте свою.

### Шаг 1. Исходники

```bash
mkdir -p ~/d2df-web && cd ~/d2df-web
git clone https://github.com/Doom2D/Doom2D-Forever.git vendor/Doom2D-Forever
# или официальный репозиторий проекта (GPL-3)
```

### Шаг 2. Бутстрап FPC и кросс wasm32-wasip1

См. §7. Убедитесь, что `ppcrosswasm32 -iTO` печатает `wasip1`.

### Шаг 3. Патчи движка

Либо скопируйте дифф из этого репозитория (`git -C vendor/Doom2D-Forever diff`
и неотслеживаемые `src/game/web/*`, `src/nogl/noGLWEB.inc`), либо нанесите
изменения из §4 вручную.

Чеклист после патча:

- [ ] `-dUSE_WEB` компилирует `library`, не `program`
- [ ] есть `src/game/web/system.inc` и `src/nogl/noGLWEB.inc`
- [ ] `D2DF_Start/Tick/Key/...` с `[public, alias: '...']` и `exports`
- [ ] `GetBinaryPath = '/'`
- [ ] нет `e_InitWritelnDriver` на WEB
- [ ] `PerformExecution` делает `StartSingle` и `Exit`
- [ ] `WebKey` зовёт `g_Console_ProcessBind`
- [ ] `formatstrf` заглушен, `USE_ASM` только x86
- [ ] ENet: `libraryENet := cdecl` **и** трамплины в `ENet-Pascal/enet.pp`
      (не заглушки) + JS-модуль `enet` + релей `/net`
- [ ] файлы сохранены в CP1251/latin-1

### Шаг 4. Собрать WASM

```bash
# адаптируйте пути в tools/build-wasm.sh
rm -rf tools/d2df-wasm-build
bash tools/build-wasm.sh
ls -lh public/game/Doom2DF.wasm    # ~8 МБ
```

Если компилятор орёт на отсутствующий юнит (`md5`, `dateutils`, `Generics.Collections`) —
добавьте его в `fpc-wasm-units`, как в §7.

Типичные ошибки компиляции и что делать:

| Сообщение | Что |
|-----------|-----|
| `Can't find unit Keyboard` | не обернули `g_console` в `HEADLESS` |
| `Can't find unit cthreads` / `BaseUnix` | не отрезали `CPUWASM32` |
| `Illegal assembler` в Imaging | `USE_ASM` на wasm |
| ICE `2021091801` в `utils.pas` | нужен WEB-stub `formatstrf` |
| ICE `200306067` в `g_gfx.pas` | полная очистка objdir |
| `external 'enet'` / linker wants libenet | макрос `libraryENet := cdecl` в обёртке |
| `Can't find unit WinSock2` / `BaseUnix` в ENet | не патчили `ENet-Pascal/enet.pp` (`IFNDEF USE_WEB` вокруг сокетов) |
| `enet_host_create` not found / undefined | нет Pascal-тел `enet_*` в `ENet-Pascal` |
| `APPTYPE is not supported` | предупреждение, можно игнорировать |

### Шаг 5. Упаковать WAD

Скачайте Windows-сборку D2DF (с сайта doom2d.org / GitHub Releases).
Скопируйте `data`, `maps`, `wads` в `public/game/`. Соберите `manifest.json` (§6).

Минимум, без которого игрок не создаётся:

- `data/game.WAD`
- `data/models/Doomer.WAD` (или любая модель; первая найденная станет default)
- `maps/megawads/Doom2D.WAD`

### Шаг 6. Написать JS-хост

Минимальный HTML (без React) — достаточный скелет:

```html
<canvas id="c" width="640" height="480"></canvas>
<script type="module">
  import { Doom2DFEngine } from "./engine.js";
  const canvas = document.getElementById("c");
  const eng = new Doom2DFEngine(canvas);
  await eng.load((p) => console.log(p.label, p.loaded));
  canvas.addEventListener("click", () => eng.start()); // жест пользователя
</script>
```

Перенесите `wasi.ts`, `gles1.ts`, `keys.ts`, `engine.ts` как есть, либо
перепишите, сохранив контракт импортов из §2.

Обязательные инварианты хоста:

1. `web.now_ms` → `bigint`.
2. WASI `fd_readdir` отдаёт **нижний регистр** имён.
3. WASI filestat 64 байта, `size` по смещению 32.
4. WebGL2 + VAO до первого `drawArrays`.
5. Сначала `_initialize`, потом `D2DF_Start`, потом цикл `D2DF_Tick`.
6. Клавиши — IK_* из stub, не DOM `keyCode` и не SDL scancode.

### Шаг 7. Первый запуск и отладка

Откройте DevTools → Console. Ожидаемые строки:

```
[d2df] CON: Welcome to Doom2D Forever 0.667
[d2df] need to load mapdef          ← нормально, mapdef подгрузится следом
```

Дальше смотрите `gPlayer1`:

```js
window.__d2df.playerX()   // после спавна ≠ 0 (обычно 64 на MAP01)
window.__d2df.draws()     // растёт каждый кадр (десятки тысяч / 5 с)
```

Чёрный канвас при растущих draws = GL (нет VAO / сломана MVP / alpha-test
отбрасывает всё). Draws = 0 = Tick не рисует (игра не стартовала, exception
в `D2DF_Start`).

`Model "Doomer" not found` = сломан `FindFirst` по регистру (§5.1).

`function signature mismatch` на старте = скорее всего `e_InitWritelnDriver`
или i64/`number` у `now_ms`.

`LinkError: function import web.log` = в WASM есть импорт, которого нет в
объекте `imports.web`. Либо реализуйте, либо уберите `external` из Pascal.

### Шаг 8. Проверка управления

Сразу после спавна (пока игрок не упёрся в стену и не дерётся с импом):

```js
const t = window.__controlsTest;
const x0 = t.getX();
t.setKeys(["KeyA"]); await sleep(450);
// x уменьшился, velX < 0
t.setKeys([]); await sleep(80);
t.setKeys(["KeyD"]); await sleep(450);
// x вырос, velX > 0
t.setKeys([]);
```

`setKeys` должен идти в `D2DF_Key`, а не в синтетический `KeyboardEvent`:
движок читает свой `InputBuffer`, а не DOM.

На MAP01 спавн `x≈64`. A упирается в левую стену (`x≈1`). D бежит вправо.

Для LLM-агентов поверх этого же клиента доступен компактный bridge
`window.__d2df.ai`: `observe()` возвращает текстовое состояние, `snapshot()` —
структуру, `press/release/tap()` управляют реальными `D2DF_Key`, а `chat()` и
`teamChat()` вводят сообщение через игровые бинды T/Y и `D2DF_Char`. Наблюдение
предпочтительно текстовое, screenshot нужен только для меню или геометрии.
Reusable-инструкции находятся в
[.github/skills/d2df-agent-play/SKILL.md](.github/skills/d2df-agent-play/SKILL.md)
и [.github/agents/d2df-player.agent.md](.github/agents/d2df-player.agent.md).

---

### Шаг 8.1. Проверка masterserver в браузере

Для Chromium в Ubuntu 24.04 нужны runtime-библиотеки:

```bash
sudo apt-get update
sudo apt-get install -y libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 \
  libdrm2 libgbm1 libgtk-3-0t64 libnspr4 libnss3 libx11-xcb1 \
  libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libxshmfence1 libasound2t64
```

Запустите приложение штатным `startup.sh`, затем выполните в игре путь:
`Esc` → `End Game` → `Yes` → `Multiplayer` → `Join Game` → `Server List`.
После нажатия `Server List` дождитесь ответа мастера.

Проверить результат можно в DevTools:

```js
window.__d2df.net()
window.__d2df.logs().slice(-30)
```

Успешный запрос имеет `hosts: 1`, `datagrams > 0`, `recv > 0` и
`lastError: ""`. Лог содержит `CON: NET: Fetching server list...`.
Проверка 31 августа 2026 получила `events: 4`, `datagrams: 13`, `recv: 7`.

---

## 9. Грабли (прочитать до того, как чинить «чёрный экран»)

1. **Исходники CP1251.** UTF-8 правка одного байта кириллицы в комментарии
   ломает парсер Pascal на соседних строках. Откат `git checkout` + патч
   через `latin-1`.
2. **Инкрементальный FPC → ICE 200306067.** Полная чистка objdir.
3. **`library` + `_initialize`.** Не вызывайте `_start`. Не собирайте `program`.
4. **`now_ms` это i64.** `BigInt(Date.now())`, не `Date.now()`.
5. **`e_InitWritelnDriver` нельзя.** Signature mismatch на `OpenFunc`.
6. **Не финализировать лог / sys_Final на WEB.** Иначе Tick работает по
   уничтоженному состоянию.
7. **`g_Console_ProcessBind`, не только `KeyPress`.** Иначе персонаж стоит.
8. **`FNMatch` регистрозависимый.** `Doomer.WAD` ≠ `*.wad`. Lower-case readdir.
9. **WebGL2 без VAO = чёрный кадр при живых draw-call'ах.**
10. **Квады → треугольники на стороне Pascal.** JS получает уже `GL_TRIANGLES`.
    Не пытайтесь скармливать WebGL `GL_QUADS`.
11. **Не эмулировать Node WASI в браузере.** Свой preview1 + память.
12. **filestat size @ offset 32, структура 64 байта.** Частая ошибка — 48-байтовый
    layout старых черновиков WASI.
13. **Автостарт языка.** `gAskLanguage := False`, иначе меню блокирует MAP01.
14. **`--no-fbo --like-win --rw-dir /`.** Другой набор аргументов ищет файлы
    не там и включает FBO, которого нет.
15. **ENet — два файла и релей.** Снять `external` недостаточно: в сабмодуле
    `ENet-Pascal/enet.pp` нужны отказ от `WinSock2`/`BaseUnix` и тела всех
    `enet_*` (теперь трамплины в JS, не заглушки). Иначе «Can't find unit
    BaseUnix» или undefined reference. Браузерный UDP = HTTP/WS-посредник
    [tools/udp-relay.mjs](tools/udp-relay.mjs); без него коннект (`send`)
    откроет сессию и сразу получит ошибку релей.
16. **Не путать с doom2d-rembo.** Другой код, другие WAD.
17. **AudioContext только в клике Play.** Создать/resume до `D2DF_Start`, иначе
    autoplay policy глушит и музыку, и SFX. `decodeAudioData` без running
    context тоже бесполезен для WAV-парсера (`createBuffer`).
18. **jsxm не через бандлер.** `"sideEffects": false` выкидывает IIFE из
    production — по ссылке будут SFX без музыки. Класть в `public/game/jsxm/`
    и грузить `<script>`. `row = []` без `var` падает в ES-модуле, если всё
    же бандлить. Комментарии Pascal вида `(* ... (snd.*) *)` закрывают `*)`
    слишком рано — не ставить `*)` внутри `(* *)`.
19. **Wrap текстур — REPEAT, не CLAMP_TO_EDGE.** Движок не вызывает
    `glTexParameteri(WRAP)` для обычных текстур и ждёт дефолт OpenGL 1.x.
    `e_DrawFill` с `XCount>1` при CLAMP рисует чёрные панели. WebGL2 → REPEAT;
    WebGL1 NPOT + REPEAT = incomplete → чёрное, там CLAMP.
20. **Не кормить WebGL view в WASM-memory.** `texImage2D`/`texSubImage2D`
    только из `heap.slice(...)`. Pointer — `ptr >>> 0`. Пустой
    `texImage2D(..., null)` заменять нулевым буфером; WebGL2 internal =
    `RGBA8`, не unsized `RGBA`.
21. **Magenta `(255,0,255)` — колоркей.** 24-bit TGA приходят с A=255;
    без ключа спрайты/HUD — розовые пятна. Ключ на upload (только непрозрачный
    magenta) + `discard` в шейдере при `u_useTex`. Незатекстуренные квады
    TEXTURE_NONE (тоже magenta) не трогать.
22. **`GL_CLAMP` (`0x2900`) в WebGL нет.** Мапить в `CLAMP_TO_EDGE`.
    `glTexParameterf` для wrap/filter — через тот же integer-маппинг.
23. **WASM занят — WS молчит.** `g_Net_Connect` / скачивание карты крутятся
    в Pascal и не возвращаются в JS event loop. Приём датаграмм там —
    **синхронный** `XMLHttpRequest` на `/net/recv?wait=` (`timeout>0`).
    `responseType = arraybuffer` на sync XHR в Chrome запрещён:
    `overrideMimeType` + `responseText` → байты.
    **`xhr.timeout` на sync XHR в document кидает InvalidAccessError** —
    `recv(wait>0)` глотал исключение и список серверов всегда был пустой.
    Таймаут только серверный (`?wait=`).
    **Нельзя** ставить `sys_Delay` на каждый `ProcessLoading`: загрузка MAP01
    зовёт его сотни раз и Play зависает. Delay только если `NetHost <> nil`.
    В игровом цикле (`timeout=0`) только очередь WebSocket, без sync XHR.
    **`host_create` не должен звать `/net/open`.** `g_Net_Slist_Pulse` при
    пустом `mlist` создавал и убивал host каждый кадр — десятки sync POST
    `/net/open`+`/net/close`. Локально они дешёвые (~7 мс), через превью-прокси
    Play замирает. Open только из `send` / `recv(wait>0)`.
    **WS upgrade не должен звать `createSession()`.** Иначе CONNECT и GET
    списка серверов уходят с разных UDP-портов, мастер не отвечает,
    «Could not connect to masterserver.» Цеплять WS к HTTP-сессии (`?id=`).
    **После join send в rAF — по WebSocket.** Каждый тик уходит позиция;
    sync `POST /net/send` через превью-прокси замораживает карту.
    **Но `WS.send` не флашится, пока sync XHR держит поток** (connect /
    Wait_MapInfo). Поэтому WS только при `host_service(0)`; блокирующие
    циклы всегда HTTP POST+GET. Recv wait≥200 мс через прокси — минимум
    1.5 с. LAN-scan на WEB выключен.
25. **Join ≠ hash error.** `I_NET_ERR_HASH` («Your WAD is different from
    server's!») часто **не** про несовпадение файла. После `NET_MSG_INFO`
    движок зовёт `g_Res_DownloadMapWAD`, который **раньше** сразу слал
    `NTF_CLIENT_MAP_REQUEST` в канал 11 и при любом сбое этого канала
    возвращал `''` — даже если нужный WAD уже лежит в `/maps`
    (Smolensk DM = `CTF2_NFK.dfz`, MD5 `be4b1435…` совпадает с комплектом).
    Сначала матч по имени+MD5, `Wait_MapInfo` — потом; если info не пришёл,
    локальный файл всё равно берётся. JS ENet: не сжимать `channelCount`
    ниже 12, `peer_send(11)` доращивает канал, фрагменты двигают
    `inReliable` (иначе `DONE` после 8 КБ-чанков не доходит).
    `ensureDir(/maps/downloads)` + `/wads/downloads`. Релей
    `MAX_PAYLOAD` = 65535, не 4096.
26. **Join ≠ живая карта.** После «Player joined» кадр карты есть, но стоит:
    `StartClient` блокирует JS на секунды, `ProcessMessage` догоняет
    `Time_Delta/28ms` сотнями `Update()` в том же Tick. WS `onopen` не
    успевает, send идёт sync HTTP, полный стейт с сервера приходит пакетом
    с `dataLen` больше буфера → `RangeError` в `SEND_RELIABLE`/`Uint8Array`,
    `D2DF_Tick` бросает, старый цикл ставил `running=false` и **убивал rAF**.
    На WEB: `ResetTimer` после connect, `t := min(t, 4)`, clamp длины
    ENet-пейлоадов, склейка фрагментов с clamp (без `RangeError`),
    `MSize=0` обрывает `HandlePacket` (иначе «unknown message ID: 0»
    крутится вечно), `handleDatagram` в try/catch, Tick логирует
    ошибку и **продолжает rAF**.
24. **Vercel ≠ UDP.** Релей — долгий Node-процесс. В Grok-превью он на
    том же `:8080`. На опубликованной ссылке задайте `VITE_UDP_RELAY`.

---

## 10. Что сознательно не портировалось

| Подсистема | Статус | Почему |
|------------|--------|--------|
| Звук (FMOD / OpenAL / SDL_mixer) | заменён `USE_WEBSOUND` | нативные `.so`; Web Audio играет WAV/OGG/MP3/XM. MIDI (`MThd`) молчит |
| Сеть ENet | JS ENet 1.3 + UDP-релей | браузер без UDP; клиент совместим с нативными серверами. Хост/LAN нет |
| Holmes (in-game editor UI) | выключен | тянет SDL + FlexUI |
| miniupnpc | выключен | нативный код |
| FBO / bloom | `--no-fbo` | достаточно отрисовки в backbuffer канваса |
| Полноценный GL 2.1 | не нужен | игра — ортографические квады |

Карта, монстры, предметы, оружие, физика, HUD, консоль, меню — оригинальные.

---

## 11. Структура репозитория (этот проект)

```
vendor/Doom2D-Forever/     исходники + WEB-патчи (GPL-3)
tools/build-wasm.sh        кросс-сборка wasm
tools/source-main/         FPC trunk (ppcrosswasm32)
tools/fpc322/              бутстрап FPC 3.2.2
tools/fpc-wasm-units/      md5, paszlib, dateutils, generics, …
tools/d2df-wasm-build/     .o/.ppu игры (можно удалять)
public/game/Doom2DF.wasm   готовый модуль
public/game/manifest.json  список WAD
public/game/data|maps|wads контент Windows-релиза
public/game/jsxm/          jsxm (classic <script>, не бандл)
src/game/*.ts(x)           JS-хост
src/routes/index.tsx       страница с GameView
src/lib/og/site.json       карточка «Doom2D Forever», цвет #C44A38
WEB-PORT.md                этот гайд (обновлять вместе с кодом)
changelog.md               история пользовательских изменений
AGENTS.project.md          правило: держать оба md в синхроне
```

Фронт — TanStack Start + React 19 + Tailwind v4. Для самого порта это
неважно: хост может быть любым HTML-файлом. React здесь только ради
оверлея Play и сенсорных кнопок.

---

## 12. Контрольный список «готово»

- [ ] `Doom2DF.wasm` экспортирует `_initialize` и все `D2DF_*`
- [ ] импорты `gl`, `wasi_snapshot_preview1`, `web.{now_ms,set_size}`, `snd.*`
- [ ] после Play в логе нет `Can't create player`
- [ ] `playerX ≠ 0`, draws растут
- [ ] на канвасе виден MAP01 (коричневые стены, морпех, HUD)
- [ ] A уменьшает X, D увеличивает X
- [ ] мобильные кнопки жмут те же `IK_*`
- [ ] повторная сборка после `rm -rf d2df-wasm-build` проходит
- [ ] после Play: `__d2df.audio().loads > 0`, в логе `[snd] xm play "..."` (MAP01)
- [ ] H (огонь) увеличивает `audio().plays`
- [ ] стены/пол тайлятся, спрайты и HUD без magenta; `__d2df.tex().errors === 0`
- [ ] join нативного сервера с WAD из комплекта (Smolensk DM / `CTF2_NFK.dfz`)
      не даёт `Your WAD is different from server's!`; в логе
      `local map wad [...] matches server hash`

Если все пункты зелёные — в браузере крутится настоящий Doom2D Forever.
