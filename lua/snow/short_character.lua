-- 简码字让位过滤器
-- 一简字和声笔字在自己的短码上优先，其他路径让出单字位置并保留候选。

local snow = require "snow.snow"
local order = require "snow.shortcut_order"
local shortcut_priority = require "snow.shortcut_priority"

---@class ShortCharacterEnv: Env
---@field short_codes table<string, string>
---@field abb_codes table<string, boolean>
---@field profile boolean
---@field shortcut_owners ShortcutOwners|nil

local filter = {}

---@param env Env
---@return table<string, string>, table<string, boolean>
function filter.load_codes(env)
  ---@type table<string, string>
  local short_codes = {}
  ---@type table<string, boolean>
  local abb_codes = {}
  local dictionary = snow.read_dictionary(snow.get_dictionary_path(env))
  for code, words in pairs(dictionary) do
    if code:match("^[bpmfdtnlgkhjqxzcsrywe][aviuo]*$") and code:len() <= 3 and words[1]
        and ((code:len() <= 2 and utf8.len(words[1]) == 1)
          or (code:len() == 3 and (utf8.len(words[1]) == 1 or utf8.len(words[1]) >= 2 and utf8.len(words[1]) <= 4))) then
      short_codes[words[1]] = code
      if code:len() == 3 and utf8.len(words[1]) >= 2 and utf8.len(words[1]) <= 4 then abb_codes[code] = true end
    end
  end
  return short_codes, abb_codes
end

---@param env ShortCharacterEnv
function filter.init(env)
  env.short_codes, env.abb_codes = filter.load_codes(env)
  env.profile = os.getenv("SNOW_SHORT_PROFILE") == "1"
  local id = env.engine.schema and env.engine.schema.schema_id
  if id == "snow_liandao" or id == "snow_landao" or id == "snow_lanpin" then
    env.shortcut_owners = shortcut_priority.load(id)
  end
end

---@param candidate Candidate
---@param input string
---@param context Context
---@param short_codes table<string, string>
---@return boolean
function filter.needs_postponing(candidate, input, context, short_codes)
  local text = candidate.text
  if (text == "的" or text == "了") and #input <= 2 then
    return true
  end
  local code = short_codes[text]
  local pair = context:get_property("shape_status") == "initial_pair"
      or candidate.type == "initial_pair"
  return code ~= nil and code ~= input and (utf8.len(text) == 1
      or pair and input:len() >= 4)
end

---@param segment Segment
---@param env ShortCharacterEnv
function filter.tags_match(segment, env)
  return segment:has_tag("abc")
end

---@param translation Translation
---@param env ShortCharacterEnv
function filter.func(translation, env)
  local context = env.engine.context
  local input = (snow.current(context) or "") .. (context:get_property("shape_input") or "")
  local is_abb = input:match("^[bpmfdtnlgkhjqxzcsrywe][aviuo][aviuo]$") ~= nil
  local started = env.profile and os.clock() or 0
  local examined, accepted = 0, 0
  order.stream(translation, function(candidate)
    return filter.needs_postponing(candidate, input, context, env.short_codes)
        or shortcut_priority.needs_postponing(candidate, input, context, env.shortcut_owners)
  end, function(candidate)
    if env.profile then examined = examined + 1 end
    local pinned = (candidate.comment or ""):find("📌", 1, true)
        or (candidate.comment or ""):find("📍", 1, true)
    -- 莲道三键内的非标准简词只保留唯一归属；长码仍只让位，标准四码原样保留。
    local owner = env.shortcut_owners and env.shortcut_owners.words[candidate.text]
    if owner and owner ~= input and input:len() <= 3 and not pinned
        and (context:get_property("shape_status") == "initial_pair" or candidate.type == "initial_pair"
          or utf8.len(candidate.text) > 2) then
      return false
    end
    -- 同码长迁移：揉搓的三键简词归 rov；二键、标准四码与补辅不删候选。
    local relocated_code = env.short_codes[candidate.text]
    if candidate.text == "揉搓" and relocated_code == "rov" and input:len() == 3 and input ~= relocated_code
        and (context:get_property("shape_status") == "initial_pair" or candidate.type == "initial_pair") then
      return false
    end
    -- 声辅辅的词长限制独立于让位；手动固顶仍可覆盖空槽与词长。
    local allow = not is_abb or pinned ~= nil or env.abb_codes[input] == true and utf8.len(candidate.text) >= 2 and utf8.len(candidate.text) <= 4
    if env.profile and allow then accepted = accepted + 1 end
    return allow
  end)
  if env.profile then
    io.stderr:write(string.format("short_character profile input=%s examined=%d accepted=%d cpu_ms=%.3f\n",
      input, examined, accepted, (os.clock() - started) * 1000))
  end
end

return filter
