package.path = "./lua/?.lua;" .. package.path

local snow = { kNoop = 2, kAccepted = 1, keymap_keys = {}, shortcuts_keys = {},
  keymap_helper_launch_time = 0, shortcuts_helper_launch_time = 0 }
package.preload["snow.snow"] = function() return snow end
package.preload["snow.number"] = function() return {} end
rime_api = {
  get_user_data_dir = function() return "C:/Rime Data" end,
  get_distribution_code_name = function() return "Weasel" end,
}
log = { warning = function() end }
function KeyEvent(repr)
  return {
    repr = function() return repr end,
    eq = function(_, other) return repr == other:repr() end,
    release = function() return repr:find("Release+", 1, true) ~= nil end,
    ctrl = function() return repr:find("Control+", 1, true) ~= nil end,
    alt = function() return repr:find("Alt+", 1, true) ~= nil end,
    super = function() return repr:find("Super+", 1, true) ~= nil end,
    keycode = repr:byte(-1), modifier = repr:find("+", 1, true) and 4 or 0,
  }
end
local commands, symbols, launches, shells = {}, {}, 0, {}
local running, missing, fail_write = true, false, false
local original_open, original_loadlib, original_execute = io.open, package.loadlib, os.execute
io.open = function(path, mode)
  if missing and path:find("/shortcuts/", 1, true) then return nil end
  if path:match("%.alive$") and not running then return nil end
  if mode == "wb" then
    if fail_write then return nil end
    return { write = function(_, content) table.insert(commands, { path = path, content = content }) end,
      close = function() end }
  end
  return { read = function() return tostring(os.time()) end, close = function() end }
end
package.loadlib = function(_, symbol)
  table.insert(symbols, symbol)
  return function() launches = launches + 1 end
end
os.execute = function(command) table.insert(shells, command) end
local function context()
  local properties = {}
  return { input = "abcd", caret_pos = 2, ascii = false,
    get_option = function(self) return self.ascii end,
    is_composing = function(self) return self.input ~= "" end,
    get_property = function(_, key) return properties[key] or "" end,
    set_property = function(_, key, value) properties[key] = value end }
end
local function environment(ctx, id, key)
  return { engine = { context = ctx, schema = { schema_id = id,
    config = { get_string = function(_, path)
      if path == "shortcuts/key" then return key end
    end } } } }
end
local help = require("snow.keymap").shortcuts
local ctx = context()
local env = environment(ctx, "snow_yipin")
help.init(env)
assert(env.available and #commands == 0 and launches == 0)
assert(symbols[1] == "snow_shortcuts_launch", "快捷键表须使用独立原生启动入口")
assert(help.func(KeyEvent("Control+f"), env) == snow.kAccepted)
assert(commands[1].path:match("snow%-pinyin%-shortcuts%-v1%.command$"))
assert(commands[1].content:match("^toggle\tsnow_yipin:.*\tC:/Rime Data/lua/snow/shortcuts/snow_yipin.svg$"))
assert(ctx.input == "abcd" and ctx.caret_pos == 2, "查看帮助必须保留编码与光标")
assert(snow.keymap_keys.snow_yipin == nil, "不能把一拼的普通字母登记为键位图键")

local stats = require("snow.statistics").processor
local statistics = { db = {}, engine = env.engine, schema_id = "snow_yipin", steps = { { effective = 1 } },
  composing = true, committed = true, chord_keys = { [102] = true }, held = {} }
assert(stats.func(KeyEvent("Control+f"), statistics) == snow.kNoop)
assert(#statistics.steps == 1 and next(statistics.held) == nil and statistics.committed,
  "帮助键不能被统计或并击逻辑消耗，也不能清空待结算输入")

local count = #commands
for _, repr in ipairs({ "f", "Control+g", "Control+Shift+f", "Alt+f", "Release+Control+f" }) do
  assert(help.func(KeyEvent(repr), env) == snow.kNoop, repr)
end
ctx.ascii = true
assert(help.func(KeyEvent("Control+f"), env) == snow.kNoop)
ctx.ascii = false
assert(#commands == count)

help.init(environment(context(), "snow_sipin"))
assert(#commands == count, "新应用会话不能抢写另一会话的帮助表")
local changed = environment(ctx, "snow_liandao")
help.init(changed)
assert(commands[#commands].content:match("^follow\tsnow_liandao:"))
assert(launches == 0, "切换方案只发跟随命令，不启动进程")

running = false
help.func(KeyEvent("Control+f"), changed)
help.func(KeyEvent("Control+f"), changed)
assert(launches == 1 and #shells == 0, "启动无控制台，心跳建立前限制重复启动")
assert(snow.keymap_helper_launch_time == 0, "不能抑制独立键位图的首次启动")
fail_write = true
assert(help.func(KeyEvent("Control+f"), changed) == snow.kNoop)
fail_write = false

missing = true
local unavailable = environment(context(), "snow_hepin")
help.init(unavailable)
assert(not unavailable.available and snow.shortcuts_keys.snow_hepin == nil)
assert(help.func(KeyEvent("Control+f"), unavailable) == snow.kNoop)
missing = false
local disabled = environment(context(), "snow_yipin", "")
help.init(disabled)
assert(not disabled.available and snow.shortcuts_keys.snow_yipin == nil)
local custom = environment(context(), "snow_yipin", "Control+r")
help.init(custom)
assert(help.func(KeyEvent("Control+f"), custom) == snow.kNoop)
assert(help.func(KeyEvent("Control+r"), custom) == snow.kAccepted)

for _, platform in ipairs({ "Squirrel", "fcitx5", "ibus", "hamster", "trime" }) do
  rime_api.get_distribution_code_name = function() return platform end
  rime_api.get_user_data_dir = function() return "/home/中文 空格/O'Rime" end
  snow.shortcuts_helper_launch_time = 0
  local unix = environment(context(), "snow_landao")
  help.init(unix)
  if platform == "hamster" or platform == "trime" then
    assert(not unix.available, "手机端不能启用桌面帮助")
  else
    assert(help.func(KeyEvent("Control+f"), unix) == snow.kAccepted)
    assert(shells[#shells]:find("O'\\''Rime", 1, true), "Unix 路径必须安全引用单引号与空格")
    assert(shells[#shells]:match("2>&1 &$"))
  end
end

io.open, package.loadlib, os.execute = original_open, original_loadlib, original_execute
print("desktop_shortcuts.test.lua: ok")
