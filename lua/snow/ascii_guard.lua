-- 西文模式快捷键保护处理器
-- 在西文模式（ascii_mode）下，除切回中文的 ascii_mode 快捷键外，
-- 将所有带修饰键的组合键（Ctrl / Alt / Super）直接放行给前台应用，避免与编辑器快捷键冲突。

local snow = require "snow.snow"

local processor = {}

---@class AsciiGuardEnv: Env
---@field allowed_keys KeyEvent[]

local default_ascii_mode_keys = {
  "Control+Shift+2",
  "Control+Shift+at",
}

---@param item ConfigMap
---@param key string
---@return string|nil
local function get_string_value(item, key)
  local value = item:get_value(key)
  return value and value:get_string() or nil
end

---@param item ConfigMap
---@return boolean
local function targets_ascii_mode(item)
  return get_string_value(item, "toggle") == "ascii_mode"
      or get_string_value(item, "set_option") == "ascii_mode"
      or get_string_value(item, "unset_option") == "ascii_mode"
end

---@param env AsciiGuardEnv
function processor.init(env)
  env.allowed_keys = {}
  local config = env.engine.schema.config
  local bindings = config and config:get_list("key_binder/bindings")
  if bindings then
    for i = 1, bindings.size do
      local item = bindings:get_at(i - 1)
      local map = item and item:get_map()
      if map and targets_ascii_mode(map) then
        local accept = get_string_value(map, "accept")
        if accept and accept ~= "" then
          table.insert(env.allowed_keys, KeyEvent(accept))
        end
      end
    end
  else
    for _, repr in ipairs(default_ascii_mode_keys) do
      table.insert(env.allowed_keys, KeyEvent(repr))
    end
  end
end

---@param key_event KeyEvent
---@param env AsciiGuardEnv
function processor.func(key_event, env)
  if key_event:release() then
    return snow.kNoop
  end
  local context = env.engine.context
  if not context:get_option("ascii_mode") then
    return snow.kNoop
  end
  if not (key_event:ctrl() or key_event:alt() or key_event:super()) then
    return snow.kNoop
  end
  for _, allowed in ipairs(env.allowed_keys) do
    if key_event:eq(allowed) then
      return snow.kNoop
    end
  end
  return snow.kRejected
end

return processor
