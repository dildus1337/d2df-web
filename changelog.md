# Changelog

Все заметные изменения веб-порта Doom2D Forever. Формат близок к
[Keep a Changelog](https://keepachangelog.com/ru/1.1.0/).

Этот файл **обновляется вместе с кодом** (см. [AGENTS.project.md](AGENTS.project.md)).
Технические детали и как повторить порт — в [WEB-PORT.md](WEB-PORT.md).

## Unreleased

_(сюда пишутся правки, которые ещё не в `main`)_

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
