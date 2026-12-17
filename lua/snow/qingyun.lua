-- 冰雪清韵方案过滤器

local snow = require "snow.snow"

local filter = {}

---@class QingyunEnv: Env
---@field fixed table<string, string>
---@field fixed_path string|nil
---@field reverse_lookup table<string, string>
---@field lookup_pinyin ReverseLookup|nil
---@field memory Memory
---@field chaifen ReverseLookup|nil
---@field chaifen_cache table<string, string>
---@field preedit_cache table<string, string>

---@param env QingyunEnv
function filter.init(env)
  env.fixed_path = rime_api.get_user_data_dir() .. "/snow_qingyun.fixed.txt"
  env.fixed = snow.acquire_tsv and snow.acquire_tsv(env.fixed_path) or snow.table_from_tsv(env.fixed_path)
  local reverse_lists = {}
  for code, content in pairs(env.fixed) do
    for word in content:gmatch("[^%s]+") do
      local list = reverse_lists[word]
      if not list then
        list = {}
        reverse_lists[word] = list
      end
      list[#list + 1] = code
    end
  end
  -- 反查值压平为空格分隔字符串，避免数千个常驻小表在每次按键翻译时拖慢 Lua GC。
  env.reverse_lookup = {}
  for word, list in pairs(reverse_lists) do
    if #list > 1 then
      table.sort(list)
    end
    env.reverse_lookup[word] = table.concat(list, " ")
  end
  reverse_lists = nil
  env.lookup_pinyin = ReverseLookup("snow_pinyin")
  env.memory = Memory(env.engine, env.engine.schema, "pinyin")
  env.chaifen = ReverseLookup("snow_qingyun_chaifen")
  env.chaifen_cache = {}
  env.preedit_cache = {}
  collectgarbage()
end

---@param candidate Candidate
local function is_pinyin(candidate)
  return candidate.preedit:sub(1, 1) == "["
end

local consonants = {
  b = true, p = true, m = true, f = true, d = true, t = true, n = true, l = true,
  g = true, k = true, h = true, j = true, q = true, x = true, z = true, c = true,
  s = true, r = true, w = true, y = true, v = true,
}

local affixes = { "a", "o", "e", "i", "u", ";", ",", ".", "/" }

---@param candidate Candidate
---@param env QingyunEnv
local function prettify_preedit(candidate, env)
  local original = candidate.preedit
  local cached = env.preedit_cache[original]
  if cached then
    candidate.preedit = cached
    return
  end
  local preedit = original:sub(1, 1) == "[" and original:sub(2, -2) or original
  local parts = {}
  local previous = ""
  for index = 1, preedit:len() do
    local current = preedit:sub(index, index)
    if consonants[previous] and consonants[current] then
      table.insert(parts, " ")
    end
    table.insert(parts, current)
    previous = current
  end
  candidate.preedit = table.concat(parts)
  env.preedit_cache[original] = candidate.preedit
end

---@param translation Translation
---@param env QingyunEnv
function filter.func(translation, env)
  local count = 0
  local context = env.engine.context
  local input = snow.current(context) or ""
  local segment = context.composition:toSegmentation():back()
  local buffered = context:get_option("buffered")
  local character_only = context:get_option("character")
  local show_chaifen = context:get_option("chaifen")
  local input_len = #input
  local is_short_code = (input_len == 1 or input_len == 2)
      and consonants[input:sub(1, 1)] == true
      and (input_len == 1 or consonants[input:sub(2, 2)] == true)
  local is_abc = segment and segment:has_tag("abc") or false
  for candidate in translation:iter() do
    -- 历史候选与其他方案共用同一套排序和选择行为，不受清韵的
    -- 缓冲、单字模式、拆分提示等候选加工影响。
    if candidate.type == "history" then
      yield(candidate)
      goto continue
    end
    if buffered and not is_pinyin(candidate) then
      local result = env.lookup_pinyin and env.lookup_pinyin:lookup(candidate.text) or ""
      ---@type Candidate[]
      local candidates = {}
      for pinyin in result:gmatch("[^%s]+") do
        env.memory:dict_lookup(pinyin, true, 100)
        for entry in env.memory:iter_dict() do
          if entry.text == candidate.text then
            local phrase = Phrase(env.memory, "phrase", candidate.start, candidate._end, entry)
            local c = phrase:toCandidate()
            c.comment = candidate.comment
            snow.comment(c, pinyin)
            c.quality = entry.weight
            table.insert(candidates, c)
          end
        end
      end
      table.sort(candidates, function(a, b) return a.quality > b.quality end)
      for _, c in ipairs(candidates) do
        yield(c)
      end
      goto continue
    end
    if candidate.type == "sentence" and (not is_pinyin(candidate)) then
      goto continue -- 过滤掉冰雪清韵形码的组句候选
    end
    if character_only and utf8.len(candidate.text) > 1 then
      goto continue
    end
    if is_short_code then -- 生成一简十重提示
      if count == 0 then
        local hint = ""
        for _, letter in ipairs(affixes) do
          local code = input .. letter
          local word_list = env.fixed[code]
          if word_list then
            local word = word_list:match("^[^%s]+")
            if input:len() == 1 or utf8.len(word) > 1 then
              ---@type string
              hint = hint .. word .. letter .. " "
            end
          end
        end
        if utf8.len(candidate.text) > 1 then -- 第一个候选就是词
          local c = Candidate("placeholder", candidate.start, candidate._end, "🈚️", hint)
          c.preedit = candidate.preedit
          count = count + 1
          prettify_preedit(c, env)
          yield(c)
          if not buffered then
            return
          end
          goto continue
        else
          snow.comment(candidate, hint)
        end
      else
        goto continue
      end
      count = count + 1
    elseif utf8.len(candidate.text) == 1 and (is_pinyin(candidate) or (segment and (segment:has_tag("pinyin") or segment:has_tag("stroke")))) then -- 生成反查提示
      local codes = env.reverse_lookup[candidate.text]
      if codes then
        snow.comment(candidate, codes)
      end
    else
      local codes = env.reverse_lookup[candidate.text]
      if codes then
        local shorter_codes = {}
        for code in codes:gmatch("[^%s]+") do
          if #code < input_len then
            shorter_codes[#shorter_codes + 1] = code
          end
        end
        if #shorter_codes > 0 then
          snow.comment(candidate, table.concat(shorter_codes, " "))
        end
      end
    end
    if show_chaifen then
      local chaifen = env.chaifen_cache[candidate.text]
      if chaifen == nil then
        chaifen = env.chaifen and env.chaifen:lookup(candidate.text) or ""
        env.chaifen_cache[candidate.text] = chaifen
      end
      if chaifen:len() > 0 then
        snow.comment(candidate, "~ " .. chaifen:gsub("-", " "))
      end
    end
    if is_abc then
      prettify_preedit(candidate, env)
    end
    yield(candidate)
    -- 普通模式一简十重只显示首个候选；缓冲模式仍需继续输出形码字的读音。
    if is_short_code and not buffered then
      return
    end
    ::continue::
  end
end

-- 清韵的笔画反查也打 pinyin 标签；标点、历史等段不应被单字过滤、缓冲改写
---@param segment Segment
---@param env QingyunEnv
function filter.tags_match(segment, env)
  return segment:has_tag("abc") or segment:has_tag("pinyin")
end

---@param env QingyunEnv
function filter.fini(env)
  env.fixed = nil
  if snow.release_tsv then
    snow.release_tsv(env.fixed_path)
  end
  env.fixed_path = nil
  env.reverse_lookup = nil
  env.lookup_pinyin = nil
  env.memory = nil
  env.chaifen = nil
  env.chaifen_cache = nil
  env.preedit_cache = nil
  collectgarbage()
end

return filter
