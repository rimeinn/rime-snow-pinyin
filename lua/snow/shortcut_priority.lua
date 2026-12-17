-- 二字及多字简词首选分工
-- 普通简词只在非标准路径分工；易记高频白名单可让标准路径让位，不修改权重。

local snow = require "snow.snow"
local order = require "snow.shortcut_order"
local filter = {}

---@class ShortcutOwners
---@field words table<string, string>
---@field codes table<string, string>
---@field costs table<string, number>
---@field single_codes table<string, string>|nil
---@field easy_words table<string, string>|nil

---@class ShortcutPriorityEnv: Env
---@field shortcut_owners ShortcutOwners|nil

---@type table<string, ShortcutOwners>
local cache = setmetatable({}, { __mode = "v" })
local easy_schemas = { snow_landao = true, snow_lanpin = true, snow_liandao = true,
  snow_hedao = true, snow_hepin = true, snow_huandao = true }

---@param schema string
---@return ShortcutOwners|nil
function filter.load(schema)
  if cache[schema] then return cache[schema] end
  local file = io.open(rime_api.get_user_data_dir() .. "/lua/snow/shortcut_owners/" .. schema .. ".txt", "r")
  if not file then return nil end
  local data = { words = {}, codes = {}, costs = {} }
  for line in file:lines() do
    local code, word, cost = line:match("^([^\t]+)\t([^\t]+)\t(%d+)$")
    if code and word and cost then
      data.words[word], data.codes[code], data.costs[word] = code, word, tonumber(cost)
    end
  end
  file:close()
  -- 经典键道／三拼保留既有×是和动态后置，不接入当前六套的跨标准码名单。
  local easy = easy_schemas[schema] and io.open(rime_api.get_user_data_dir() .. "/lua/snow/easy_shortcuts/" .. schema .. ".txt", "r")
  if easy then
    data.easy_words = {}
    for line in easy:lines() do
      local code, word = line:match("^([^#\t]+)\t([^\t]+)\t")
      if code and word then data.easy_words[word] = code end
    end
    easy:close()
  end
  cache[schema] = data
  return data
end

---@param candidate Candidate
---@param input string
---@param context Context
---@param data ShortcutOwners|nil
---@return boolean
function filter.needs_postponing(candidate, input, context, data)
  if not data or not candidate then return false end
  local length = utf8.len(candidate.text)
  if length == 1 then
    if (candidate.text == "的" or candidate.text == "了") and #input <= 2 then
      return true
    end
    if data.single_codes then
      local short = data.single_codes[candidate.text]
      return short ~= nil and short ~= input
    end
    return false
  end
  if not length or length < 2 then return false end
  local key = context:get_property("snow_connector") or ""
  if key ~= "" and candidate.type ~= "connector_match" and candidate.type ~= "connector_fallback" then return false end
  local code, cost = input, math.max(3, #input)
  local easy = data.easy_words and data.easy_words[candidate.text]
  if easy and easy:sub(-1) ~= "[" then
    local current = key ~= "" and input .. key:upper() or input
    return current ~= easy
  end
  if key ~= "" then
    if candidate.type ~= "connector_match" then return false end
    code = input .. key:upper()
    cost = #input + (key == "[" and 1 or 2)
  elseif candidate.type == "short_pair" then
    return false -- ABA 不参加额外的固定归属分工，沿用自然词频与动态后置。
  elseif candidate.type == "short_phrase" then
    cost = #input + 1
  elseif candidate.type ~= "initial_pair" then
    return false
  end
  local selected = data.codes[code]
  if selected then return selected ~= candidate.text end
  local owner = data.words[candidate.text]
  return owner ~= nil and owner ~= code and data.costs[candidate.text] <= cost
end

---@param env ShortcutPriorityEnv
function filter.init(env)
  env.shortcut_owners = filter.load(env.engine.schema.schema_id)
  if env.shortcut_owners and env.engine.schema.config:get_string("word_length/layout") == "21x26" then
    ---@type table<string, string>
    local singles = {}
    for code, words in pairs(snow.read_dictionary(snow.get_dictionary_path(env))) do
      if #code == 1 and words[1] and utf8.len(words[1]) == 1 then singles[words[1]] = code end
    end
    env.shortcut_owners.single_codes = singles
  end
end

---@param segment Segment
---@param env ShortcutPriorityEnv
function filter.tags_match(segment, env)
  return env.shortcut_owners ~= nil and segment:has_tag("abc")
end

---@param translation Translation
---@param env ShortcutPriorityEnv
function filter.func(translation, env)
  local context = env.engine.context
  local input = snow.current(context) or ""
  order.stream(translation, function(candidate)
    return filter.needs_postponing(candidate, input, context, env.shortcut_owners)
  end)
end

return filter
