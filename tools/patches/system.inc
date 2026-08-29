(* Web / WASM system driver for Doom2D Forever *)

implementation

uses
  SysUtils, e_log, e_input, e_graphics, g_main, g_basic, g_options,
  g_window, g_console, g_game, g_menu, g_gui, g_player,
  {$INCLUDE ../../nogl/noGLuses.inc}
  ctypes;

{$WARN 5024 OFF}

function web_now_ms: Int64; cdecl; external 'web' name 'now_ms';
procedure web_log(s: PChar); cdecl; external 'web' name 'log';
procedure web_set_size(w, h: Integer); cdecl; external 'web' name 'set_size';
procedure web_delay(ms: Integer); cdecl; external 'enet' name 'delay';

var
  gWebQuit: Boolean = False;
  gWebWidth: Integer = 640;
  gWebHeight: Integer = 480;
  gWebCharQueue: array [0..31] of AnsiChar;
  gWebCharHead: Integer = 0;
  gWebCharTail: Integer = 0;

procedure WebPushChar(ch: AnsiChar);
var
  n: Integer;
begin
  n := (gWebCharTail + 1) and 31;
  if n = gWebCharHead then
    Exit;
  gWebCharQueue[gWebCharTail] := ch;
  gWebCharTail := n;
end;

function WebPopChar(out ch: AnsiChar): Boolean;
begin
  Result := gWebCharHead <> gWebCharTail;
  if Result then
  begin
    ch := gWebCharQueue[gWebCharHead];
    gWebCharHead := (gWebCharHead + 1) and 31;
  end;
end;

function sys_HandleEvents(): Boolean;
var
  ch: AnsiChar;
begin
  Result := gWebQuit;
  while WebPopChar(ch) do
    CharPress(ch);
end;

procedure sys_RequestQuit();
begin
  gWebQuit := True;
end;

procedure sys_YieldTimeSlice();
begin
end;

procedure sys_Delay(ms: Integer);
begin
  if ms > 0 then
    web_delay(ms);
end;

function sys_GetTicks(): Int64;
begin
  Result := web_now_ms();
end;

procedure sys_EnableVSync(yes: Boolean);
begin
end;

function sys_GetDisplayModes(bpp: Integer): SSArray;
begin
  Result := nil;
end;

function sys_SetDisplayMode(w, h, bpp: Integer; fullscreen, maximized, reset: Boolean): Boolean;
begin
  if w < 320 then w := 320;
  if h < 240 then h := 240;
  gWebWidth := w;
  gWebHeight := h;
  gWinSizeX := w;
  gWinSizeY := h;
  gScreenWidth := w;
  gScreenHeight := h;
  gRC_Width := w;
  gRC_Height := h;
  web_set_size(w, h);
  nogl_Init();
  Result := True;
end;

procedure sys_Repaint();
begin
end;

procedure sys_Init();
begin
  e_LogWriteln('WEB system driver');
  nogl_Init();
end;

procedure sys_Final();
begin
  nogl_Quit();
end;

procedure WebTick;
begin
  ProcessMessage();
end;

procedure WebKey(key, down: Integer);
begin
  if (key > 0) and (key < e_MaxInputKeys) then
  begin
    e_KeyUpDown(key, down <> 0);
    g_Console_ProcessBind(key, down <> 0);
  end;
end;

procedure WebChar(code: Integer);
begin
  if (code > 0) and (code < 256) then
    WebPushChar(AnsiChar(code));
end;

procedure WebResize(w, h: Integer);
begin
  if (w > 0) and (h > 0) then
    sys_SetDisplayMode(w, h, gBPP, False, False, True);
end;

function WebPlayerX: Integer;
begin
  if gPlayer1 <> nil then
    Result := gPlayer1.GameX
  else
    Result := 0;
end;

function WebPlayerVelX: Integer;
begin
  if gPlayer1 <> nil then
    Result := gPlayer1.GameVelX
  else
    Result := 0;
end;

function WebReady: Integer;
begin
  Result := 1;
end;
