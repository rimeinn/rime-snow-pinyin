-- 单字连接静态查询
-- 按实际读音和单字形辅筛选，桶间先是后上，桶内按系统词频，不读写用户词典。

local snow = require "snow.snow"
local query = {}

---@class BracketQueryEnv: Env
---@field bracket_routes string|nil
---@field bracket_words table<string, table<string, number>>|nil
---@field bracket_route_input string|nil
---@field bracket_readings table|nil
---@field bracket_result_input string|nil
---@field bracket_result table[]|nil

local function read(name)
  local file = assert(io.open(rime_api.get_user_data_dir() .. "/lua/snow/brackets/" .. name .. ".txt", "r"))
  local result = file:read("*a") or ""
  file:close()
  return result
end

---@param env BracketQueryEnv
function query.load(env)
  if env.bracket_routes then return end
  env.bracket_routes = read(env.engine.schema.schema_id)
  env.bracket_words = {}
  for first, word, last, weight in read("words"):gmatch("\n([^#\t\n]+)\t([^\t\n]+)\t([^\t\n]+)\t([^\n]+)") do
    local code = first .. " " .. last
    env.bracket_words[code] = env.bracket_words[code] or {}
    env.bracket_words[code][word] = tonumber(weight) or 0
  end
end

---@param env BracketQueryEnv
---@param input string
---@return table
function query.routes(env, input)
  query.load(env)
  if env.bracket_route_input == input then return env.bracket_readings end
  local result = {}
  local marker = "\n" .. input
  local position = env.bracket_routes:find(marker, 1, true)
  while position do
    local ending = env.bracket_routes:find("\n", position + 1, true) or (#env.bracket_routes + 1)
    local line = env.bracket_routes:sub(position + 1, ending - 1):gsub("\r$", "")
    local code, reading, characters = line:match("^([^\t]+)\t([^\t]+)\t([^\t]+)$")
    if code and code:sub(1, #input) == input then
      local route = result[reading] or { characters = {}, next_keys = {} }
      for _, codepoint in utf8.codes(characters) do route.characters[utf8.char(codepoint)] = true end
      local next_key = code:sub(#input + 1, #input + 1)
      if next_key ~= "" then route.next_keys[next_key] = true end
      result[reading] = route
    end
    position = env.bracket_routes:find(marker, ending, true)
  end
  env.bracket_route_input, env.bracket_readings = input, result
  return result
end

---@param env BracketQueryEnv
---@param input string
---@return table[]
function query.candidates(env, input)
  if env.bracket_result_input == input then return env.bracket_result end
  local routes = query.routes(env, input)
  local result = {}
  for _, tail in ipairs({ { "是", "shi4" }, { "上", "shang4" } }) do
    local words = {}
    for reading, route in pairs(routes) do
      for word, weight in pairs(env.bracket_words[reading .. " " .. tail[2]] or {}) do
        if route.characters[snow.sub(word, 1, 1)] then words[word] = math.max(words[word] or weight, weight) end
      end
    end
    for word, weight in pairs(words) do result[#result + 1] = { text = word, weight = weight } end
    if #result > 0 then
      table.sort(result, function(a, b)
        return a.weight > b.weight or a.weight == b.weight and a.text > b.text
      end)
      while #result > 6 do table.remove(result) end
      break
    end
  end
  env.bracket_result_input, env.bracket_result = input, result
  return result
end

---@param env BracketQueryEnv
function query.fini(env)
  env.bracket_routes, env.bracket_words, env.bracket_readings, env.bracket_result = nil, nil, nil, nil
end

return query
