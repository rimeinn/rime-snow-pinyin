-- 辅助码过滤器
-- 本过滤器根据上下文中的形码输入，过滤候选词，并在候选词上显示形码提示。

local snow = require "snow.snow"
local bihua = require "snow.bihua"
local auxiliary_semantics = require "snow.auxiliary_semantics"
local auxiliary_hint = require "snow.auxiliary_hint"
local initial_pair_aux = require "snow.initial_pair_aux"
local shape_completion = require "snow.shape_completion"

---@class ShapeFilterEnv: BihuaEnv
---@field shape_elements ReverseLookup|nil
---@field pinyin ReverseLookup|nil
---@field memory Memory|nil
---@field shape_mapping table<string, string>
---@field jiandao_shape_cache table<string, string>
---@field pair_standard_order string
---@field three_word_order string
---@field four_word_order string
---@field pair_aux_cache table<string, string[]>
---@field pair_aux_cache_size integer

--- 反查库加载失败时为 nil，当作查不到
---@param db ReverseLookup|nil
---@param text string
---@return string
local function lookup(db, text)
  return db and db:lookup(text) or ""
end

--- 将字符串中每一个字符替换为 map 中对应的值
---@param element string
---@param map table<string, string>
local function encode(element, map)
  local result = ""
  for _, c in utf8.codes(element) do
    local character = utf8.char(c)
    local value = map[character]
    if value then
      result = result .. value
    end
  end
  return result
end


local stroke_names = { ["1"] = "一", ["2"] = "丨", ["3"] = "丿", ["4"] = "丶", ["5"] = "乙" }
local sipin_stroke_map = { ["一"] = "e", ["丨"] = "i", ["丿"] = "u", ["丶"] = "o", ["乙"] = "a" }
local sanpin_semantics = auxiliary_semantics["21x21"]
---@type table<string, string>
local sanpin_stroke_map = {}
---@type table<string, string>
local sanpin_tone_keys = sanpin_semantics.tone_keys_by_digit
for digit, key in pairs(sanpin_semantics.stroke_keys_by_digit) do
  sanpin_stroke_map[stroke_names[digit]] = key
end

---@param map table<string, string>
---@return table<string, string>, table<string, string>
local function stroke_maps(map)
  ---@type table<string, string>
  local reverse_map = {}
  ---@type table<string, string>
  local direct_map = {}
  for stroke, key in pairs(map) do
    reverse_map[key] = stroke
  end
  for number, stroke in pairs(stroke_names) do
    direct_map[number] = map[stroke]
  end
  return reverse_map, direct_map
end

local sipin_reverse_stroke_map, sipin_direct_stroke_map = stroke_maps(sipin_stroke_map)
local sanpin_reverse_stroke_map, sanpin_direct_stroke_map = stroke_maps(sanpin_stroke_map)

--- 冰雪四拼和冰雪兰拼的笔画匹配函数
--- @param text string
--- @param partial_code string
--- @param env ShapeFilterEnv
--- @param reverse_map table<string, string>
--- @param direct_map table<string, string>
--- @param format_auxiliary? boolean
local function stroke_match(text, partial_code, env, reverse_map, direct_map, format_auxiliary)
  ---@type string?
  local prompt = nil
  if partial_code:len() > 0 then
    prompt = " 笔 " .. partial_code:gsub(".", reverse_map)
  end
  -- 未收录的字不做笔画过滤；已收录但没有启用任何来源的字不能匹配。
  local elements, known = bihua.codes(text, env)
  local match = partial_code == "" or not known
  ---@type string[]
  local codes = {}
  for _, element in ipairs(elements) do
    local code = encode(element, direct_map)
    if code:len() > partial_code:len() + 4 then
      code = code:sub(1, partial_code:len() + 4) .. "~"
    end
    table.insert(codes, code)
    ---@type boolean
    match = match or code:sub(1, #partial_code) == partial_code
  end
  local comment = table.concat(codes, " ")
  if format_auxiliary then comment = auxiliary_hint.format_codes(comment) end
  return match, prompt, comment
end

--- @param text string
--- @param partial_code string
--- @param env ShapeFilterEnv
--- @param format_auxiliary? boolean
local function radical_match(text, partial_code, env, format_auxiliary)
  local element = lookup(env.shape_elements, text)
  local code = encode(element, env.shape_mapping)
  local shown = format_auxiliary and auxiliary_hint.format_codes(partial_code)
      or partial_code:sub(1, 1):upper() .. partial_code:sub(2)
  local prompt = " 部" .. (shown ~= "" and " " .. shown or "")
  local comment = (format_auxiliary and auxiliary_hint.format_codes(code) or code) .. " " .. element
  -- 查不到部首时 encode 返回空串；Lua 中空串为真，不能用 not code 判空。
  local match = code == "" or code:sub(1, #partial_code) == partial_code
  return match, prompt, comment
end

--- 键道的特殊处理
---@param text string
---@param current string
---@param radicals_map ReverseLookup|nil
---@param map table<string, string>
---@param cache table<string, string>
---@param schema_id string
---@param pair_standard_order? string
---@param three_word_order? string
---@param four_word_order? string
---@return string, integer[]?
local function jiandao_encode(text, current, radicals_map, map, cache, schema_id, pair_standard_order, three_word_order, four_word_order)
  -- 把 UTF-8 编码的词语拆成单个字符的列表
  ---@type string[]
  local codes = {}
  for _, codepoint in utf8.codes(text) do
    local char = utf8.char(codepoint)
    local code = cache[char]
    if code == nil then
      local radicals = lookup(radicals_map, char)
      code = ""
      for _, radical_codepoint in utf8.codes(radicals) do
        local r = utf8.char(radical_codepoint)
        local radical_code = map[r] or ""
        code = code .. radical_code
      end
      cache[char] = code
    end
    table.insert(codes, code)
  end
  if #codes == 2 and current:len() == 1 then -- 630
    return (codes[2] or "??"):sub(1, 2)
  elseif #codes == 1 then
    -- 如果只有一个字符，直接返回对应的编码
    local code = shape_completion.single(codes[1] or "")
    return schema_id == "snow_liandao" and code:sub(1, 4) or code
  end
  -- 普通词组取每个字的形码首码；活动冰雪兰道采用 10aaf1dda23f 的
  -- 12/231/23，经典冰雪键道继续使用 12/231/24。
  for i, code in ipairs(codes) do
    codes[i] = code:sub(1, 1)
  end
  ---@type integer[]
  local positions
  if #codes == 2 then
    positions = initial_pair_aux.positions(pair_standard_order or "12")
  elseif #codes == 3 then
    local order = three_word_order or "231"
    positions = { order:byte(1) - 48, order:byte(2) - 48, order:byte(3) - 48 }
  elseif #codes == 4 then
    local order = four_word_order or "24"
    positions = { order:byte(1) - 48, order:byte(2) - 48 }
  else
    -- 五字及以上词统一按末两字 PL（倒数第二字、末字）取形辅。
    positions = { #codes - 1, #codes }
  end
  local result = ""
  local code_positions = {}
  for _, position in ipairs(positions) do
    result = result .. codes[position]
    if codes[position] ~= "" then code_positions[#code_positions + 1] = position end
  end
  return result, code_positions
end

---@param order string
---@return integer[]
local function parse_word_order(order)
  ---@type integer[]
  local result = {}
  for index = 1, order:len() do
    table.insert(result, order:byte(index) - 48)
  end
  return result
end

---@param length integer
---@param three_order? string
---@param four_order? string
---@return integer[]
local function sanpin_auxiliary_positions(length, three_order, four_order)
  if length == 1 then return { 1 } end
  if length == 2 then return { 1, 2 } end
  if length == 3 then return parse_word_order(three_order or "213") end
  if length == 4 then return parse_word_order(four_order or "23") end
  -- 五字及以上词统一按末两字 PL（倒数第二字、末字）取调辅。
  return { length - 1, length }
end

---@param candidate Candidate?
---@param env ShapeFilterEnv
---@return string[]?
local function sanpin_spellings(candidate, env)
  if not candidate or not env.memory then return nil end
  local phrase = candidate:get_genuine():to_phrase()
  return phrase and env.memory:decode(phrase.entry.code) or nil
end

---@param text string
---@param position integer
---@param spellings string[]?
---@param tone_keys table<string, string>
---@param env ShapeFilterEnv
---@return string[]
local function sanpin_tone_options(text, position, spellings, tone_keys, env)
  ---@type string[]
  local result = {}
  ---@type table<string, boolean>
  local seen = {}
  ---@param spelling string
  local function add(spelling)
    local tone = spelling:match("([1-5])$")
    local key = tone and tone_keys[tone] or nil
    if key and not seen[key] then
      seen[key] = true
      table.insert(result, key)
    end
  end
  if spellings and spellings[position] then
    add(spellings[position])
    return result
  end
  local character = snow.sub(text, position, position)
  for spelling in lookup(env.pinyin, character):gmatch("%S+") do add(spelling) end
  return result
end

---@param current string
---@param word_length integer
---@param pair_standard_order string
---@param three_word_order? string
---@param four_word_order? string
---@return integer[]?, string?
local function sanpin_route(current, word_length, pair_standard_order, three_word_order, four_word_order)
  local initial = "[bpmfdtnlgkhjqxzcsrywe]"
  ---@type string?
  local suffix
  if word_length == 1 then
    suffix = current:match("^" .. initial .. "[a-z]([ivuao]*)$")
    return suffix and { 1 } or nil, suffix
  elseif word_length == 2 then
    suffix = current:match("^" .. initial .. "[a-z]" .. initial .. "[a-z]([ivuao]*)$")
    return suffix and initial_pair_aux.positions(pair_standard_order) or nil, suffix
  end
  suffix = current:match("([ivuao]*)$") or ""
  local sound = suffix == "" and current or current:sub(1, -suffix:len() - 1)
  local groups = {}
  for group in sound:gmatch(initial .. "[A-Z]?") do table.insert(groups, group) end
  if #groups < 3 or table.concat(groups) ~= sound or word_length < #groups then return nil, nil end
  return sanpin_auxiliary_positions(#groups, three_word_order, four_word_order), suffix
end

---@param text string
---@param current string
---@param env ShapeFilterEnv
---@param candidate Candidate?
---@return string?
local function sanpin_auxiliary_hint(text, current, env, candidate)
  local word_length = utf8.len(text)
  if not word_length then return nil end
  local positions, suffix = sanpin_route(
    current, word_length, env.pair_standard_order or "12", env.three_word_order, env.four_word_order)
  if not positions or suffix == nil then return nil end
  local spellings = sanpin_spellings(candidate, env)
  local codes = { "" }
  for _, position in ipairs(positions) do
    local options = sanpin_tone_options(text, position, spellings, sanpin_tone_keys, env)
    if #options == 0 then return nil end
    ---@type string[]
    local expanded = {}
    for _, code in ipairs(codes) do
      for _, key in ipairs(options) do table.insert(expanded, code .. key) end
    end
    codes = expanded
  end
  local next_tones = auxiliary_hint.next_codes(codes, suffix)
  if next_tones == "" then return nil end
  return auxiliary_hint.label("调", next_tones, positions, #suffix)
end

---@param text string
---@param suffix string
---@param env ShapeFilterEnv
---@param candidate Candidate?
local function initial_pair_match(text, suffix, env, candidate)
  if utf8.len(text) ~= 2 then return false, nil, nil end
  local id = env.engine.schema.schema_id
  local tone_mode = id == "snow_lanpin" or id == "snow_sanpin"
  local cache_key = text
  if tone_mode and candidate then
    local phrase = candidate:get_genuine():to_phrase()
    if phrase then cache_key = cache_key .. "\t" .. phrase.entry.code:print() end
  end
  local order = env.pair_standard_order or "12"
  local cached = env.pair_aux_cache[cache_key]
  if cached then
    return initial_pair_aux.match(cached, suffix, tone_mode and "tone" or "shape", order)
  end
  ---@type string[][]
  local options = {}
  local spellings = tone_mode and sanpin_spellings(candidate, env) or nil
  for position = 1, 2 do
    local character = snow.sub(text, position, position)
    if tone_mode then
      local tones = sanpin_tone_options(text, position, spellings, sanpin_tone_keys, env)
      local strokes = bihua.codes(character, env)
      local values = {}
      for _, tone in ipairs(tones) do
        if #strokes == 0 then table.insert(values, tone) end
        for _, stroke in ipairs(strokes) do
          table.insert(values, tone .. (sanpin_semantics.stroke_keys_by_digit[stroke:sub(1, 1)] or ""))
        end
      end
      options[position] = #values > 0 and values or { "" }
    else
      options[position] = { jiandao_encode(character, "", env.shape_elements,
        env.shape_mapping, env.jiandao_shape_cache, id) }
    end
  end
  local codes = initial_pair_aux.codes(options, order)
  if env.pair_aux_cache_size >= 4096 then
    env.pair_aux_cache = {}
    env.pair_aux_cache_size = 0
  end
  env.pair_aux_cache[cache_key] = codes
  env.pair_aux_cache_size = env.pair_aux_cache_size + 1
  return initial_pair_aux.match(codes, suffix, tone_mode and "tone" or "shape", order)
end

local filter = {}

---@class ShapeFilterState
---@field id string
---@field current string
---@field is_pinyin boolean
---@field show_chaifen boolean
---@field initial_pair boolean
---@field sipin_passthrough boolean
---@field sanpin_initial_pair boolean
---@field sanpin_passthrough boolean
---@field jiandao_active boolean

---@param env ShapeFilterEnv
---@return ShapeFilterState
local function current_state(env)
  local context = env.engine.context
  local segment = context.composition:toSegmentation():back()
  local id = env.engine.schema.schema_id
  local current = snow.current(context) or ""
  local shape_input = context.get_property and context:get_property("shape_input") or ""
  local sipin_passthrough = false
  local sanpin_initial_pair = false
  local sanpin_passthrough = false
  local jiandao_active = false
  if id == "snow_sipin" then
    sipin_passthrough = shape_input:len() == 0
        and not rime_api.regex_match(current, "[bpmfdtnlgkhjqxzcsrwyv][aeiou]{3}")
  elseif id == "snow_lanpin" or id == "snow_sanpin" then
    sanpin_initial_pair = shape_input:len() > 0
        and context:get_property("shape_status") == "initial_pair"
    sanpin_passthrough = shape_input:len() == 0
        and not rime_api.regex_match(current, "[bpmfdtnlgkhjqxzcsrywe][a-z][viuoa]")
  elseif id == "snow_landao" or id == "snow_jiandao" or id == "snow_liandao" then
    if id == "snow_jiandao" then
      jiandao_active = shape_input:len() > 0
          or rime_api.regex_match(current, "[bpmfdtnlgkhjqxzcsrywe][a-z]([bpmfdtnlgkhjqxzcsrywe][a-z]?)?")
    else
      jiandao_active = shape_input:len() > 0
          or current:find("[BPMFDTNLGKHJQXZCSRYWE]") ~= nil
          or rime_api.regex_match(current, "[bpmfdtnlgkhjqxzcsrywe]{2,}")
    end
  end
  return {
    id = id,
    current = current,
    is_pinyin = segment and segment:has_tag("pinyin") or false,
    show_chaifen = context.get_option and context:get_option("chaifen") or false,
    initial_pair = context.get_property and context:get_property("shape_status") == "initial_pair" or false,
    sipin_passthrough = sipin_passthrough,
    sanpin_initial_pair = sanpin_initial_pair,
    sanpin_passthrough = sanpin_passthrough,
    jiandao_active = jiandao_active,
  }
end

---@param env ShapeFilterEnv
function filter.init(env)
  local config = env.engine.schema.config
  local dir = rime_api.get_user_data_dir() .. "/lua/snow/"
  local id = env.engine.schema.schema_id
  local is_sanpin = id == "snow_lanpin" or id == "snow_sanpin"
  env.pair_standard_order = config:get_string("translator/word_auxiliary_order") or "12"
  env.three_word_order = config:get_string("translator/three_word_auxiliary_order")
      or (is_sanpin and "213" or "231")
  env.four_word_order = config:get_string("translator/four_word_auxiliary_order")
      or (is_sanpin and "23" or "24")
  env.pair_aux_cache = {}
  env.pair_aux_cache_size = 0
  if id == "snow_sipin" or id == "snow_lanpin"
      or id == "snow_sanpin" then
    bihua.load_strokes(env)
  end
  if id == "snow_lanpin" or id == "snow_sanpin" then
    env.pinyin = ReverseLookup("snow_pinyin")
    env.memory = Memory(env.engine, env.engine.schema, "translator")
  end
  local shape_elements = config:get_string("translator/shape_elements") or "snow_bushou"
  env.shape_elements = ReverseLookup(shape_elements)
  local shape_mapping = config:get_string("translator/shape_mapping") or "radical_sipin.txt"
  env.shape_mapping = snow.table_from_tsv(dir .. shape_mapping)
  env.jiandao_shape_cache = {}
end

local short_character_strokes = require "snow.short_character_strokes"

local function short_character_prompt(id, code)
  local key = code:sub(2)
  if not short_character_strokes[id] then return " " .. auxiliary_hint.label("形", key) end
  if short_character_strokes[id] and not short_character_strokes[id][code] then
    return " " .. auxiliary_hint.label("调", key)
  end
  return " " .. auxiliary_hint.label("笔", key)
end

local function shortcut_display(text, shape_input, state, candidate)
  -- 声辅辅简词是完整固定槽：显示其已输入辅码及实际字位，不冒充后续可补码。
  local tone_shortcut = state.id == "snow_lanpin" or state.id == "snow_sanpin"
  local shape_shortcut = state.id == "snow_landao" or state.id == "snow_jiandao" or state.id == "snow_liandao"
  local shortcut_aux = tone_shortcut and shape_input == ""
      and state.current:match("^[bpmfdtnlgkhjqxzcsrywe]([aviuo][aviuo])$")
      or shape_shortcut and state.current:match("^[bpmfdtnlgkhjqxzcsrywe]$")
        and shape_input:match("^[aviuo][aviuo]$")
  local word_length = shortcut_aux and utf8.len(text)
  if shortcut_aux and word_length and word_length >= 2 and not text:match("^[A-Za-z0-9]+$") and candidate
      and (candidate.type == "fixed" or candidate.comment:find("📌", 1, true)
        or candidate.comment:find("📍", 1, true)) then
    local label = tone_shortcut and (word_length == 2 and "调笔" or "调") or "形"
    local positions = word_length == 2 and { 2, 2 } or { 2, 3 }
    return " " .. auxiliary_hint.label(label, shortcut_aux),
        auxiliary_hint.label(label, shortcut_aux, positions)
  end
end

local function match_candidate(text, shape_input, env, state, candidate)
  -- 兰拼／三拼把声辅两键留在主输入中；兰道等由 shape_processor 分离辅键。
  if (state.id == "snow_lanpin" or state.id == "snow_sanpin")
      and shape_input == "" and state.current:match("^[bpmfdtnlgkhjqxzcsrywe][aviuo]$")
      and utf8.len(text) == 1 and candidate
      and (candidate.comment:find("📌", 1, true) or candidate.comment:find("📍", 1, true)) then
    return true, short_character_prompt(state.id, state.current), nil, true
  end
  if (state.id == "snow_lanpin" or state.id == "snow_sanpin")
      and shape_input == "" and state.current:match("^[bpmfdtnlgkhjqxzcsrywe][aviuo][aviuo]$")
      and utf8.len(text) == 1 and candidate and candidate.type == "fixed" then
    return true, " " .. auxiliary_hint.label("调", state.current:sub(2, 2))
        .. " " .. auxiliary_hint.label("笔", state.current:sub(3), nil, 1), nil, true
  end
  -- 固顶生成时已按本方案的读音或首笔验证声辅字。
  if (state.id == "snow_landao" or state.id == "snow_jiandao" or state.id == "snow_liandao"
      or state.id == "snow_lanpin" or state.id == "snow_sanpin")
      and state.current:match("^[bpmfdtnlgkhjqxzcsrywe]$")
      and shape_input:match("^[aviuo]$") and utf8.len(text) == 1
      and candidate and (candidate.comment:find("📌", 1, true)
        or candidate.comment:find("📍", 1, true)) then
    return true, short_character_prompt(state.id, state.current .. shape_input), nil, true
  end
  -- 明确加辅时，只保留完整输入码上显式固顶的英数。
  if shape_input ~= "" and text:match("^[A-Za-z0-9]+$") then
    if not candidate or not (candidate.comment:find("📌", 1, true)
        or candidate.comment:find("📍", 1, true)) then return false, nil, nil end
  end
  if (state.id == "snow_landao" or state.id == "snow_jiandao" or state.id == "snow_liandao"
      or state.id == "snow_lanpin" or state.id == "snow_sanpin")
      and ((candidate and candidate.type == "initial_pair") or state.initial_pair
        or state.sanpin_initial_pair) then
    if initial_pair_aux.is_composable(text) then return false, nil, nil end
    local matched, prompt, comment = initial_pair_match(text, shape_input, env, candidate)
    -- 空置声声辅（SSB）显式固顶允许以三四字词或首笔点兜底：常规匹配失败时对单辅固顶兜底放行。
    if not matched and #shape_input == 1 and candidate
        and (candidate.type == "fixed" or candidate.comment:find("📌", 1, true)
          or candidate.comment:find("📍", 1, true)) then
      local tone_mode = state.id == "snow_lanpin" or state.id == "snow_sanpin"
      local label = tone_mode and (utf8.len(text) == 2 and "调笔" or "调") or "形"
      return true, " " .. auxiliary_hint.label(label, shape_input), nil
    end
    return matched, prompt ~= "" and prompt or nil, comment
  end
  if state.id == "snow_sipin" then -- 冰雪四拼
    if state.sipin_passthrough then
      return true, nil, nil
    end
    if shape_input:sub(1, 1) == "1" then
      return radical_match(text, shape_input:sub(2), env)
    else
      return stroke_match(text, shape_input, env, sipin_reverse_stroke_map, sipin_direct_stroke_map)
    end
  elseif state.id == "snow_lanpin"
      or state.id == "snow_sanpin" then -- 冰雪兰拼／冰雪三拼
    if shape_input == "" then
      local comment = sanpin_auxiliary_hint(text, state.current, env, candidate)
      if comment then return true, nil, comment end
    end
    if state.sanpin_passthrough then
      return true, nil, nil
    end
    if shape_input:sub(1, 1) == "1" then
      return radical_match(text, shape_input:sub(2), env, true)
    else
      return stroke_match(text, shape_input, env, sanpin_reverse_stroke_map, sanpin_direct_stroke_map, true)
    end
  elseif state.id == "snow_landao"
      or state.id == "snow_jiandao" or state.id == "snow_liandao" then -- 冰雪兰道／冰雪键道／冰雪莲道
    if state.is_pinyin or state.jiandao_active then
      local prompt = shape_input:len() > 0 and " " .. auxiliary_hint.label("形", shape_input) or nil
      if not state.is_pinyin and shape_input:len() > 0 then
        local groups = {}
        for group in state.current:gmatch("[bpmfdtnlgkhjqxzcsrywe][A-Z]?") do
          table.insert(groups, group)
        end
        local text_length = utf8.len(text)
        -- 简拼补辅时不把辅序套到尚未输完声母的更长补全词上（如四声母加辅不放行五字以上补全）。
        if #groups >= 3 and table.concat(groups) == state.current
            and text_length and text_length > #groups then
          return false, prompt, nil
        end
      end
      local code, positions = jiandao_encode(
        text, state.current, env.shape_elements, env.shape_mapping, env.jiandao_shape_cache,
        state.id, env.pair_standard_order, env.three_word_order, env.four_word_order)
      local match = code == "" or code:sub(1, #shape_input) == shape_input
      local comment
      if not state.is_pinyin and state.current:len() == 1 then
        comment = "" -- 630 不需要提示
      elseif positions and code ~= "" then
        local remaining = auxiliary_hint.next_codes({ code }, shape_input)
        comment = remaining ~= "" and auxiliary_hint.label("形", remaining, positions, #shape_input) or ""
      else
        comment = auxiliary_hint.format_codes(code)
        if utf8.len(text) == 1 and (state.show_chaifen or state.is_pinyin) then
          local chaifen = lookup(env.shape_elements, text)
          comment = comment .. " " .. chaifen
        end
      end
      return match, prompt, comment
    else
      return true, nil, nil
    end
  elseif state.id == "snow_yipin" then -- 冰雪一拼
    local partial_code = ""
    local prompt = ""
    local element = lookup(env.shape_elements, text)
    local code = encode(element, env.shape_mapping)
    local comment = (code .. " " .. element):gsub("rj", "'")
    if shape_input:sub(1, 1) == "v" then
      partial_code = shape_input:sub(2, -2):gsub("([a-z])%1", function(a, b)
        return a:upper()
      end)
      prompt = (" " .. partial_code):gsub("rj", "'")
    end
    local match = partial_code == "" or code == partial_code
    return match, prompt, comment
  else
    return true, nil, nil
  end
end

---@param text string
---@param shape_input string
---@param env ShapeFilterEnv
---@param state? ShapeFilterState
---@param candidate? Candidate
---@return boolean, string?, string?, boolean?
function filter.handle_candidate(text, shape_input, env, state, candidate)
  state = state or current_state(env)
  local accepted, prompt, comment, compact = match_candidate(text, shape_input, env, state, candidate)
  if accepted then
    local shortcut_prompt, shortcut_comment = shortcut_display(text, shape_input, state, candidate)
    if shortcut_prompt then return accepted, shortcut_prompt, shortcut_comment, true end
  end
  return accepted, prompt, comment, compact
end

---@param translation Translation
---@param env ShapeFilterEnv
function filter.func(translation, env)
  local context = env.engine.context
  local shape_input = context:get_property("shape_input") or ""
  local state = current_state(env)
  local has_candidate = false
  local has_match = false
  ---@type string?
  local first_preedit = nil
  for candidate in translation:iter() do
    has_candidate = true
    local show, prompt, comment, compact_input = filter.handle_candidate(candidate.text, shape_input, env, state, candidate)
    if not first_preedit and prompt then
      first_preedit = candidate.preedit .. prompt
    end
    if show then
      if comment then snow.comment(candidate, comment) end
      if prompt then
        -- 声辅单字与声辅辅简词由路径决定缩写，不能依赖展示标点来识别。
        if compact_input then
          candidate.preedit = state.current:sub(1, 1) .. prompt
        else
          candidate.preedit = candidate.preedit .. prompt
        end
      end
      has_match = true
      yield(candidate)
    end
  end
  if has_candidate and not has_match then
    local segment = context.composition:toSegmentation():back()
    if not segment then
      return
    end
    local candidate = Candidate("hint", segment.start, segment._end, "🈚️", "无匹配候选词")
    candidate.preedit = first_preedit or ""
    yield(candidate)
  end
end

---@param segment Segment
---@param env Env
function filter.tags_match(segment, env)
  return segment:has_tag("abc") or segment:has_tag("pinyin")
end

---@param env ShapeFilterEnv
function filter.fini(env)
  env.shape_elements = nil
  env.pinyin = nil
  env.memory = nil
  env.shape_mapping = nil
  env.pair_aux_cache = nil
  bihua.release_strokes(env)
  collectgarbage()
end

return filter
