-- 可撤销连接处理器与过滤器
-- 普通核心编码与大写连接绑定分离；仅在明确确认或下一词顶屏时提交。

local snow = require "snow.snow"
local defaults = require "snow.connector_config"
local auxiliary_hint = require "snow.auxiliary_hint"
local vacancy = require "snow.vacancy"

---@class ConnectorProcessorEnv: Env
---@field connector_defaults table<string, string>
---@field connector_selection integer|nil
---@field option_connection Connection
---@field update_connection Connection
---@field connector_preference_path string
---@field connector_preference_key string
---@field connector_long_single boolean
---@field connector_singles string

---@class ConnectorEntry
---@field text string
---@field tier integer
---@field side string
---@field next_keys string

---@class ConnectorFilterEnv: Env
---@field connector_defaults table<string, string>
---@field connector_schema string
---@field connector_key string|nil
---@field connector_index string
---@field vacancy_translator Translator|nil
---@field vacancy_memory Memory|nil
---@field vacancy_projection Projection|nil
---@field vacancy_cache table<string, boolean>

local processor = {}
local filter = {}
local property = "snow_connector"
local base_property = "snow_connector_base"
local initials = "bpmfdtnlgkhjqwvxrzcsy"

---@param env ConnectorProcessorEnv
---@param input string
local function single_legal(env, input)
  return input ~= "" and env.connector_singles:find("\n" .. input, 1, true) ~= nil
end

---@param input string
---@param long_single? boolean
---@return boolean
local function legal(input, long_single)
  local S, B = "[bpmfdtnlgkhjqwvxrzcsy]", "[aeuio]"
  if input:match("^" .. S:rep(4) .. "$") then return false end
  if input:match("^[bpmfdtnlgkhjqwvxrzcsy]$") then return true end
  if input:match("^[bpmfdtnlgkhjqwvxrzcsy][a-z][bpmfdtnlgkhjqwvxrzcsy]$") then return true end
  if (long_single or #input <= 6) and input:match("^" .. S .. "[a-z]" .. B .. "*$") then return true end
  if #input > 6 then return false end
  return input:match("^" .. S .. "[a-z]" .. S .. "[a-z]" .. B .. "*$") ~= nil
    or input:match("^" .. S:rep(3) .. B .. "+$") ~= nil
    or input:match("^" .. S .. B .. S .. B .. "*$") ~= nil
end

---@param context Context
local function reset(context)
  context:set_property(property, "")
  context:set_property(base_property, "")
end

---@param context Context
---@return boolean
local function editable(context)
  local segment = context.composition:toSegmentation():back()
  return segment ~= nil and segment.start == 0 and segment._end == #context.input
    and segment:has_tag("abc") and context.caret_pos == #context.input
    and context:get_property("shape_input") == "" and not context:get_option("buffered")
end

---@param env ConnectorProcessorEnv
function processor.init(env)
  local id = env.engine.schema.schema_id
  env.connector_defaults = defaults[id] or {}
  env.connector_long_single = id == "snow_hepin"
  env.connector_singles = ""
  if env.connector_defaults["["] then
    local file = io.open(rime_api.get_user_data_dir() .. "/lua/snow/connectors/" .. id .. "_single.txt", "r")
    if file then env.connector_singles = file:read("*a") or ""; file:close() end
  end
  local context = env.engine.context
  reset(context)
  env.connector_preference_path = rime_api.get_user_data_dir() .. "/snow_connector_preferences.yaml"
  env.connector_preference_key = "schemas/" .. id .. "/enabled"
  local preferences = Config()
  preferences:load_from_file(env.connector_preference_path)
  local saved = preferences:get_bool(env.connector_preference_key)
  context:set_option("connector_mode", saved ~= false)
  env.option_connection = context.option_update_notifier:connect(function(ctx, name)
    if name == "connector_mode" then
      -- Reload before saving so a second session cannot overwrite another schema's preference.
      local current = Config()
      current:load_from_file(env.connector_preference_path)
      current:set_bool(env.connector_preference_key, ctx:get_option(name))
      if not current:save_to_file(env.connector_preference_path) then
        log.error("connector: could not save mode preference")
      end
    end
    if name == "connector_mode" or name == "ascii_mode" or name == "buffered" then
      reset(ctx)
      ctx:refresh_non_confirmed_composition()
    end
  end)
  env.update_connection = context.update_notifier:connect(function(ctx)
    if ctx.input == "" then reset(ctx) end
  end)
end

---@param env ConnectorProcessorEnv
---@param key_event KeyEvent|nil
---@return integer
local function commit(env, key_event)
  local context = env.engine.context
  local selected = context:get_selected_candidate()
  if not selected or not selected:get_genuine().type:match("^connector_") then return snow.kAccepted end
  local text = selected.text
  if key_event then snow.handover = 1 end
  snow.commit_text(env.engine, text)
  context:clear()
  reset(context)
  snow.handover = nil
  if key_event then
    snow.redispatching = true
    env.engine:process_key(key_event)
    snow.redispatching = false
  end
  return snow.kAccepted
end

---@param key_event KeyEvent
---@param env ConnectorProcessorEnv
function processor.func(key_event, env)
  local context = env.engine.context
  -- 组合键交给后续 key_binder；导航与翻页不能撤销待确认的连接。
  -- 真正的编辑键由重派发后的 Home／Delete 等分支处理，模式切换由 notifier 清理。
  if snow.redispatching or key_event:release() or key_event:ctrl()
      or key_event:alt() or key_event:super() then return snow.kNoop end
  if not context:get_option("connector_mode") or context:get_option("ascii_mode") then return snow.kNoop end
  local active = context:get_property(property) ~= ""
  if key_event:caps() then
    if active then reset(context); context:refresh_non_confirmed_composition() end
    return snow.kNoop
  end
  if active and key_event.keycode == snow.kBackSpace then
    local base = context:get_property(base_property)
    if editable(context) and base ~= "" and context.input:sub(1, #base) == base
        and context.input:sub(#base + 1):match("^[aeuio]+$") then
      context:pop_input(1)
      return snow.kAccepted
    end
    reset(context)
    context:refresh_non_confirmed_composition()
    -- Later refinements have all been undone; now remove the connector binding.
    local segment = context.composition:toSegmentation():back()
    if segment and env.connector_selection then segment.selected_index = env.connector_selection end
    env.connector_selection = nil
    return snow.kAccepted
  end
  if active and key_event.keycode == snow.kEscape then
    reset(context); context:clear()
    return snow.kAccepted
  end
  if not editable(context) then
    if active then reset(context); context:refresh_non_confirmed_composition() end
    return snow.kNoop
  end
  local incoming = utf8.char(key_event.keycode)
  if incoming == "[" and not active and env.connector_defaults["["] and single_legal(env, context.input) then
    local segment = context.composition:toSegmentation():back()
    env.connector_selection = segment and segment.selected_index or nil
    context:set_property(base_property, context.input)
    context:set_property(property, "[")
    context:refresh_non_confirmed_composition()
    return snow.kAccepted
  end
  if incoming:match("^[A-Z]$") and env.connector_defaults[incoming:lower()] then
    if legal(context.input, env.connector_long_single) then
      if not active then
        local segment = context.composition:toSegmentation():back()
        env.connector_selection = segment and segment.selected_index or nil
      else
        env.connector_selection = nil
      end
      context:set_property(base_property, context.input)
      context:set_property(property, incoming:lower())
      context:refresh_non_confirmed_composition()
      return snow.kAccepted
    end
    -- Preserve ordinary four-main-key long-word continuation.
    return snow.kNoop
  end
  if not active then return snow.kNoop end
  if incoming:match("^[aeuio]$") then
    local allowed = context:get_property(property) == "[" and single_legal(env, context.input .. incoming)
      or context:get_property(property) ~= "[" and legal(context.input .. incoming, env.connector_long_single)
    if allowed then
      context:push_input(incoming)
    end
    return snow.kAccepted
  end
  if incoming:match("^[a-z]$") and initials:find(incoming, 1, true) then return commit(env, key_event) end
  if key_event.keycode == snow.kSpace then return commit(env, nil) end
  if key_event.keycode == snow.kReturn then return commit(env, nil) end
  -- These are the schema's explicit candidate selectors, not ordinary next-word input.
  local digit = incoming:match("^[23890]$") and (incoming == "0" and 5 or ({ ["2"] = 1, ["3"] = 2, ["8"] = 3, ["9"] = 4 })[incoming])
  if digit then
    local segment = context.composition:toSegmentation():back()
    if segment and segment.menu then
      local page = math.floor(segment.selected_index / 6)
      local index = page * 6 + digit
      if segment.menu:get_candidate_at(index) then segment.selected_index = index; return commit(env, nil) end
    end
    return snow.kAccepted
  end
  if incoming:match("^[0-9A-Z]$") then return snow.kAccepted end
  if incoming:match("^[,%.;:/!?%[%]，。]$") then return commit(env, key_event) end
  -- Navigation remains native; left/right edits cancel the binding before editing the raw core.
  if key_event.keycode == 0xff51 or key_event.keycode == 0xff53
      or key_event.keycode == 0xffff or key_event.keycode == 0xff50 or key_event.keycode == 0xff57 then
    reset(context); context:refresh_non_confirmed_composition()
  end
  return snow.kNoop
end

---@param env ConnectorProcessorEnv
function processor.fini(env)
  env.option_connection:disconnect()
  env.update_connection:disconnect()
end

---@param env ConnectorFilterEnv
function filter.init(env)
  env.connector_schema = env.engine.schema.schema_id
  env.connector_defaults = defaults[env.connector_schema] or {}
  env.connector_index = ""
  env.vacancy_cache = {}
end

---@param segment Segment
---@param env ConnectorFilterEnv
function filter.tags_match(segment, env)
  local ctx = env.engine.context
  return segment:has_tag("abc") and ctx:get_option("connector_mode")
    and ctx:get_property(property) ~= "" and editable(ctx)
end

---@param env ConnectorFilterEnv
---@param key string
local function load_index(env, key)
  if env.connector_key == key then return end
  -- One key at a time: never retain all 21 dictionaries in the Lua heap.
  env.connector_key = key
  env.connector_index = ""
  local path = rime_api.get_user_data_dir() .. "/lua/snow/connectors/" .. env.connector_schema .. "_" .. key .. ".txt"
  local file = io.open(path, "r")
  if not file then return end
  env.connector_index = file:read("*a") or ""
  file:close()
end

---@param index string
---@param input string
---@return ConnectorEntry[]
local function lookup(index, input)
  local entries = {}
  local marker = "\n" .. input .. "\t"
  local position = index:find(marker, 1, true)
  while position do
    local ending = index:find("\n", position + 1, true) or (#index + 1)
    local line = index:sub(position + #marker, ending - 1):gsub("\r$", "")
    local tier, text, side, next_keys = line:match("^(%d+)\t([^\t]+)\t[^\t]+\t(%a+)\t([aeuio%-]+)$")
    if next_keys == "-" then next_keys = "" end
    if tier and text and (side == "pre" or side == "post") then
      table.insert(entries, { text = text, tier = tonumber(tier) or 0, side = side, next_keys = next_keys or "" })
    end
    -- Generated records for an input are contiguous; never scan subsequent buckets.
    position = index:sub(ending, ending + #marker - 1) == marker and ending or nil
  end
  return entries
end

---@param input string
---@param length integer
---@param env ConnectorFilterEnv
---@return string
local function display_core(input, length, env)
  local start = length == 1 and 3 or 5
  local offset = 0
  local prefix = input
  if length == 2 and input:sub(3, 3):match("^[aeuio]$") then
    start = 3 -- 声声空桶。
  elseif length >= 3 and input:sub(2, 2):match("^[aeuio]$") then
    -- 声辅声的首辅嵌在第二键，后补辅仍延续同一序列。
    prefix = input:sub(1, 1) .. auxiliary_hint.format_codes(input:sub(2, 2)) .. input:sub(3)
    start = length == 3 and 4 or 5
    offset = 1
  elseif length == 3 and input:sub(4, 4):match("^[aeuio]$") then
    -- AAA+B 与 AAAU 的第四键角色取决于实际音节是否占桶，与主翻译器共用判定。
    if not env.vacancy_translator then
      local schema = env.engine.schema
      env.vacancy_translator = Component.Translator(env.engine, "vacancy", "script_translator")
      env.vacancy_memory = Memory(env.engine, schema, "vacancy")
      env.vacancy_projection = Projection(schema.config:get_list("vacancy/canonical_format") or {})
    end
    local segment = env.engine.context.composition:toSegmentation():back()
    if segment and env.vacancy_memory and env.vacancy_projection
        and vacancy.is_empty(input:sub(3, 4), segment, env.vacancy_translator,
          env.vacancy_memory, env.vacancy_projection, env.vacancy_cache) then
      start = 4
    end
  end
  return prefix:sub(1, start - 1) .. auxiliary_hint.format_codes(input:sub(start), nil, offset)
end

---@param context Context
---@param key string
---@param length integer
---@param env ConnectorFilterEnv
---@return string
local function preedit(context, key, length, env)
  local input = context.input
  local base = context:get_property(base_property)
  local binding = key == "[" and "·[" or key:upper()
  local display = display_core(input, length, env)
  if base ~= "" and input:sub(1, #base) == base and #input > #base then
    return display:sub(1, #base) .. binding .. " " .. auxiliary_hint.label("续", input:sub(#base + 1))
  end
  return display .. binding
end

---@param text string
local function han(text)
  if text == "" then return false end
  for _, c in utf8.codes(text) do
    if not (c >= 0x3400 and c <= 0x9fff or c >= 0x20000 and c <= 0x323af) then return false end
  end
  return true
end

---@param translation Translation
---@param env ConnectorFilterEnv
function filter.func(translation, env)
  local context = env.engine.context
  local key = context:get_property(property)
  local tail = env.connector_defaults[key]
  if not tail then for candidate in translation:iter() do yield(candidate) end; return end
  load_index(env, key)
  local input = context.input
  local entries = lookup(env.connector_index, input)
  if #entries > 0 then
    local tier = entries[1].tier
    for _, entry in ipairs(entries) do
      if entry.tier ~= tier then break end
      local comment = entry.side == "pre" and snow.sub(entry.text, 1, 1) .. "_"
        or "__" .. snow.sub(entry.text, -1, -1)
      if entry.next_keys ~= "" then
        local next_keys = entry.next_keys:gsub(".", "%0/"):sub(1, -2)
        comment = comment .. " " .. auxiliary_hint.label("续", next_keys)
      end
      local candidate = Candidate("connector_match", 0, #input, entry.text, comment)
      candidate.preedit = preedit(context, key, entry.tier + 1, env)
      yield(candidate)
    end
  else
    local count = 0
    for core in translation:iter() do
      if core._end == #input and han(core.text) and (key ~= "[" or utf8.len(core.text) == 1) then
        local comment = "__" .. tail .. (core.comment and core.comment ~= "" and " " .. core.comment or "")
        local candidate = Candidate("connector_fallback", 0, #input, core.text .. tail, comment)
        candidate.preedit = preedit(context, key, utf8.len(core.text) or 1, env)
        if core.preedit and core.preedit ~= "" and core.preedit ~= input then
          candidate.preedit = candidate.preedit .. " (" .. core.preedit .. ")"
        end
        yield(candidate)
        count = count + 1
        if count == 6 then break end
      end
    end
  end
end

---@param env ConnectorFilterEnv
function filter.fini(env)
  env.connector_index = ""
  env.vacancy_translator = nil
  env.vacancy_memory = nil
  env.vacancy_projection = nil
  collectgarbage()
end

return { processor = processor, filter = filter, legal = legal }
