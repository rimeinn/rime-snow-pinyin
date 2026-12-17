-- 以词定字
-- https://github.com/BlindingDark/rime-lua-select-character

local snow = require "snow.snow"
local append_shi = require "snow.append_shi"

local processor = {}

---@class SelectCharacterEnv: AppendShiEnv
---@field first_key KeyEvent
---@field last_key KeyEvent

---@param env SelectCharacterEnv
function processor.init(env)
  local config = env.engine.schema.config
  env.first_key = KeyEvent(config:get_string("key_binder/select_first_character") or "bracketleft")
  env.last_key = KeyEvent(config:get_string("key_binder/select_last_character") or "bracketright")
end

---@param key_event KeyEvent
---@param env SelectCharacterEnv
function processor.func(key_event, env)
  local engine = env.engine
  local context = env.engine.context

  if key_event.modifier > 0 or (not context:has_menu()) then
    return snow.kNoop
  end
  local text = ""
  if context:get_selected_candidate() then
    text = context:get_selected_candidate().text
  end
  local first = key_event:eq(env.first_key)
  local last = key_event:eq(env.last_key)
  local length = utf8.len(text)
  -- 短码可能同时有多字固顶和单音节候选，先尊重用户当前选中的词长。
  -- 多字以词定字不应进入自适应试查，也不承担查询菜单的开销。
  if first and length == 1 and append_shi.commit(env) then return snow.kAccepted end
  if length == 1 then
    if first then
      snow.commit_text(engine, text .. "是")
    elseif last then
      snow.commit_text(engine, text .. text)
    else
      return snow.kNoop
    end
    context:clear()
    return snow.kAccepted
  elseif length > 1 then
    if first then
      snow.commit_text(engine, text:sub(1, utf8.offset(text, 2) - 1))
      context:clear()
      return snow.kAccepted
    elseif last then
      snow.commit_text(engine, text:sub(utf8.offset(text, -1)))
      context:clear()
      return snow.kAccepted
    end
  end
  return snow.kNoop
end

---@param env SelectCharacterEnv
function processor.fini(env)
  append_shi.fini(env)
end

return processor
