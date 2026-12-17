-- 单字连接处理器与过滤器
-- [ 静态预览「是→上」，补辅可撤销；确认或下一声母顶屏时提交，不调频。

local snow = require "snow.snow"
local query = require "snow.bracket_query"
local auxiliary_hint = require "snow.auxiliary_hint"

---@class BracketEnv: Env
---@field bracket_query BracketQueryEnv
---@field bracket_layout string
---@field bracket_initials string
---@field bracket_auxiliary string
---@field bracket_update_connection Connection
---@field bracket_option_connection Connection|nil
---@field bracket_session string

local processor, filter = {}, {}
local sessions = {}
local session_number = 0
local active_property = "snow_bracket"
local base_property = "snow_bracket_base"
local base_shape_property = "snow_bracket_shape"

local function full_input(context)
  return context.input .. (context:get_property("shape_input") or "")
end

local function reset(context)
  context:set_property(active_property, "")
  context:set_property(base_property, "")
  context:set_property(base_shape_property, "")
end

local function editable(context)
  local segment = context.composition:toSegmentation():back()
  return segment and segment.start == 0 and segment._end == #context.input
      and segment:has_tag("abc") and context.caret_pos == #context.input
      and not context:get_option("buffered")
      and not (context:get_property("shape_input") or ""):find("1", 1, true)
end

---@param env BracketEnv
function processor.init(env)
  local config, context = env.engine.schema.config, env.engine.context
  env.bracket_layout = config:get_string("word_length/layout") or "21x21"
  env.bracket_initials = config:get_string("speller/initials") or "bpmfdtnlgkhjqxzcsrywe"
  env.bracket_auxiliary = env.bracket_layout == "21x26" and "aeuio" or "aviuo"
  env.bracket_query = { engine = env.engine }
  -- Context 的 Lua userdata 包装可能每次读取都不同，不能用其表键身份共享状态。
  session_number = session_number + 1
  env.bracket_session = tostring(session_number)
  sessions[env.bracket_session] = env.bracket_query
  context:set_property("snow_bracket_session", env.bracket_session)
  reset(context)
  env.bracket_update_connection = context.update_notifier:connect(function(ctx)
    if ctx.input == "" then reset(ctx) end
  end)
  if context.option_update_notifier then
    env.bracket_option_connection = context.option_update_notifier:connect(function(ctx, name)
      if name == "ascii_mode" or name == "buffered" or name == "connector_mode" then
        reset(ctx)
        ctx:refresh_non_confirmed_composition()
      end
    end)
  end
end

local function commit(env, next_key)
  local context = env.engine.context
  local selected = context:get_selected_candidate()
  if not selected or not selected:get_genuine().type:match("^bracket_") then return snow.kAccepted end
  local text = selected.text
  if next_key then snow.handover = 1 end
  snow.commit_text(env.engine, text)
  context:clear()
  reset(context)
  snow.handover = nil
  if next_key then
    snow.redispatching = true
    env.engine:process_key(next_key)
    snow.redispatching = false
  end
  return snow.kAccepted
end

---@param key_event KeyEvent
---@param env BracketEnv
function processor.func(key_event, env)
  local context = env.engine.context
  -- 组合键交给后续 key_binder；导航与翻页不能撤销待确认的连接。
  -- 真正的编辑键由重派发后的 Home／Delete 等分支处理，模式切换由 notifier 清理。
  if snow.redispatching or key_event:release() or key_event:ctrl()
      or key_event:alt() or key_event:super() then return snow.kNoop end
  local active = context:get_property(active_property) == "1"
  if context:get_option("ascii_mode") or key_event:caps() then
    if active then reset(context); context:refresh_non_confirmed_composition() end
    return snow.kNoop
  end
  if not editable(context) then
    if active then reset(context); context:refresh_non_confirmed_composition() end
    return snow.kNoop
  end
  local incoming = utf8.char(key_event.keycode)
  if not active then
    if incoming ~= "[" or context:get_property("snow_connector") ~= ""
        or env.bracket_layout == "21x26" and not context:get_option("connector_mode") then return snow.kNoop end
    local input = full_input(context)
    if input == "" or not next(query.routes(env.bracket_query, input)) then return snow.kNoop end
    context:set_property(base_property, context.input)
    context:set_property(base_shape_property, context:get_property("shape_input") or "")
    context:set_property(active_property, "1")
    context:refresh_non_confirmed_composition()
    return snow.kAccepted
  end
  if key_event.keycode == snow.kEscape then reset(context); context:clear(); return snow.kAccepted end
  if key_event.keycode == snow.kBackSpace then
    local shape = context:get_property("shape_input") or ""
    if #shape > #(context:get_property(base_shape_property) or "") then
      context:set_property("shape_input", shape:sub(1, -2))
    elseif #context.input > #(context:get_property(base_property) or "") then
      context:pop_input(1)
    else
      reset(context)
    end
    context:refresh_non_confirmed_composition()
    return snow.kAccepted
  end
  if #incoming == 1 and env.bracket_auxiliary:find(incoming, 1, true) then
    if next(query.routes(env.bracket_query, full_input(context) .. incoming)) then
      if env.bracket_layout == "21x26" or env.engine.schema.schema_id == "snow_lanpin"
          and #context.input < 3 or env.engine.schema.schema_id == "snow_sanpin" and #context.input < 3 then
        context:push_input(incoming)
      else
        context:set_property("shape_input", (context:get_property("shape_input") or "") .. incoming)
        context:refresh_non_confirmed_composition()
      end
    end
    return snow.kAccepted
  end
  if #incoming == 1 and env.bracket_initials:find(incoming, 1, true) then return commit(env, key_event) end
  if key_event.keycode == snow.kSpace or key_event.keycode == snow.kReturn then return commit(env, nil) end
  local digit = ({ ["2"] = 1, ["3"] = 2, ["8"] = 3, ["9"] = 4, ["0"] = 5 })[incoming]
  if digit then
    local segment = context.composition:toSegmentation():back()
    local index = math.floor(segment.selected_index / 6) * 6 + digit
    if segment.menu and segment.menu:get_candidate_at(index) then segment.selected_index = index; return commit(env, nil) end
    return snow.kAccepted
  end
  if incoming:match("^[0-9A-Z]$") then return snow.kAccepted end
  if incoming:match("^[,%.;:/!?%[%]，。]$") then return commit(env, key_event) end
  if key_event.keycode == 0xff51 or key_event.keycode == 0xff53 or key_event.keycode == 0xffff
      or key_event.keycode == 0xff50 or key_event.keycode == 0xff57 then
    reset(context); context:refresh_non_confirmed_composition()
  end
  return snow.kNoop
end

---@param env BracketEnv
function processor.fini(env)
  env.bracket_update_connection:disconnect()
  if env.bracket_option_connection then env.bracket_option_connection:disconnect() end
  sessions[env.bracket_session] = nil
  query.fini(env.bracket_query)
end

---@param env BracketEnv
function filter.init(env)
  env.bracket_query = sessions[env.engine.context:get_property("snow_bracket_session")]
end

function filter.tags_match(segment, env)
  return segment:has_tag("abc") and env.engine.context:get_property(active_property) == "1"
end

---@param translation Translation
---@param env BracketEnv
function filter.func(translation, env)
  local context = env.engine.context
  local input = full_input(context)
  -- 21×21 的五辅键不属于声韵键：第二键是五辅时为声辅入口，否则前两键是声韵。
  -- 21×26 的第二键可以是韵母或声调合韵，仍保留为音码。
  local id = env.engine.schema.schema_id
  local auxiliary_start = (id == "snow_landao" or id == "snow_jiandao" or id == "snow_liandao"
      or id == "snow_lanpin" or id == "snow_sanpin")
      and input:sub(2, 2):match("^[aviuo]$") and 2 or 3
  local preedit = input:sub(1, auxiliary_start - 1)
      .. auxiliary_hint.format_codes(input:sub(auxiliary_start)) .. "·["
  local result = query.candidates(env.bracket_query, input)
  local function emit(text, kind, tail, hint)
    local candidate = Candidate(kind, 0, #context.input, text, "__" .. tail .. (hint or ""))
    candidate.preedit = preedit
    yield(candidate)
  end
  if #result > 0 then
    -- 与 21×26 保持同样的静态候选上限。
    for _, row in ipairs(result) do emit(row.text, "bracket_match", snow.sub(row.text, -1, -1)) end
  else
    local count = 0
    for core in translation:iter() do
      if core._end == #context.input and utf8.len(core.text) == 1 and core.text:match("^[^%w%p%s]+$") then
        local text = core.text .. "是"
        emit(text, "bracket_fallback", "是", core.comment ~= "" and " " .. core.comment or "")
        count = count + 1
        if count == 6 then break end
      end
    end
  end
end

return { processor = processor, filter = filter }
