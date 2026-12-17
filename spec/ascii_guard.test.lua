package.path = "./lua/?.lua;" .. package.path

package.preload["snow.snow"] = function()
  return { kRejected = 0, kAccepted = 1, kNoop = 2 }
end

function KeyEvent(repr)
  local released = repr:find("Release%+") ~= nil
  local has_ctrl = repr:find("Control%+") ~= nil
  local has_alt = repr:find("Alt%+") ~= nil
  local has_super = repr:find("Super%+") ~= nil
  return {
    repr = function() return repr end,
    release = function() return released end,
    ctrl = function() return has_ctrl end,
    alt = function() return has_alt end,
    super = function() return has_super end,
    eq = function(_, other) return repr == other:repr() end,
  }
end

local function make_config(bindings)
  return {
    get_list = function(_, path)
      if path ~= "key_binder/bindings" or not bindings then return nil end
      return {
        size = #bindings,
        get_at = function(_, index)
          local entry = bindings[index + 1]
          return {
            get_map = function()
              return {
                get_value = function(_, key)
                  if entry[key] == nil then return nil end
                  return { get_string = function() return entry[key] end }
                end,
              }
            end,
          }
        end,
      }
    end,
  }
end

local ascii_guard = require "snow.ascii_guard"

local ascii_mode = false
local context = {
  get_option = function(_, name)
    if name == "ascii_mode" then return ascii_mode end
    return false
  end,
}

local env = {
  engine = {
    context = context,
    schema = {
      config = make_config({
        { accept = "Control+b", toggle = "buffered" },
        { accept = "Control+q", toggle = "unicode" },
        { accept = "Control+s", toggle = "chaifen" },
        { accept = "Control+Shift+1", select = ".next" },
        { accept = "Control+Shift+2", toggle = "ascii_mode" },
        { accept = "Control+Shift+at", toggle = "ascii_mode" },
        { accept = "Control+Shift+3", toggle = "full_shape" },
        { accept = "Control+Shift+4", toggle = "traditionalization" },
        { accept = "Control+Shift+5", toggle = "ascii_punct" },
      }),
    },
  },
}
ascii_guard.init(env)

-- 中文模式下所有按键都返回 kNoop，交给后续 key_binder 正常处理。
ascii_mode = false
for _, repr in ipairs({
  "Control+b",
  "Control+q",
  "Control+s",
  "Control+grave",
  "Control+Shift+1",
  "Control+Shift+2",
  "Control+Shift+3",
  "Control+Shift+4",
  "Control+Shift+5",
  "Alt+a",
  "Super+space",
}) do
  assert(ascii_guard.func(KeyEvent(repr), env) == 2, "中文模式不得拦截：" .. repr)
end

-- 西文模式下，除切换 ascii_mode 外的所有 Ctrl / Alt / Super 组合键必须返回 kRejected 放行给编辑器。
ascii_mode = true
for _, repr in ipairs({
  "Control+b",
  "Control+q",
  "Control+s",
  "Control+grave",
  "Control+Shift+1",
  "Control+Shift+3",
  "Control+Shift+4",
  "Control+Shift+5",
  "Control+Shift+exclam",
  "Control+Shift+numbersign",
  "Control+Shift+dollar",
  "Control+Shift+percent",
  "Alt+a",
  "Super+k",
}) do
  assert(ascii_guard.func(KeyEvent(repr), env) == 0, "西文模式必须放行给前台应用：" .. repr)
end

-- 切换 ascii_mode 的快捷键必须保留给 key_binder，否则无法切回中文。
for _, repr in ipairs({ "Control+Shift+2", "Control+Shift+at" }) do
  assert(ascii_guard.func(KeyEvent(repr), env) == 2, "西文模式必须保留中英切换键：" .. repr)
end

-- 释放事件与无修饰键（含临时西文回车/退格/Escape）不得被误拦截。
for _, repr in ipairs({ "Release+Control+b", "Return", "Escape", "BackSpace", "F4", "a" }) do
  assert(ascii_guard.func(KeyEvent(repr), env) == 2, "不应干扰非快捷键或释放事件：" .. repr)
end

-- 配置缺失时回退到默认的 Ctrl+Shift+2 / Ctrl+Shift+at。
local fallback_env = {
  engine = {
    context = context,
    schema = { config = make_config(nil) },
  },
}
ascii_guard.init(fallback_env)
assert(ascii_guard.func(KeyEvent("Control+Shift+2"), fallback_env) == 2)
assert(ascii_guard.func(KeyEvent("Control+Shift+at"), fallback_env) == 2)
assert(ascii_guard.func(KeyEvent("Control+b"), fallback_env) == 0)

-- 自定义 ascii_mode 快捷键（如 unset_option）同样自动放行给 key_binder。
local custom_env = {
  engine = {
    context = context,
    schema = {
      config = make_config({
        { accept = "Control+Shift+9", unset_option = "ascii_mode" },
      }),
    },
  },
}
ascii_guard.init(custom_env)
assert(ascii_guard.func(KeyEvent("Control+Shift+9"), custom_env) == 2)
assert(ascii_guard.func(KeyEvent("Control+Shift+2"), custom_env) == 0)

print("ascii_guard.test.lua: ok")
