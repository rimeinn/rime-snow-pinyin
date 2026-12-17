-- 固定过滤器
-- 本过滤器读取用户自定义的固定短语，将其与当前翻译结果进行匹配，如果匹配成功，则将特定字词固定到特定位置

local snow = require "snow.snow"

local filter = {}

---@class FixEnv: Env
---@field dict table<string, string|string[]>
---@field dict_path string|nil
---@field user_dict LevelDb|nil
---@field user_dict_name string
---@field page_size integer

---@param env FixEnv
function filter.init(env)
  local config = env.engine.schema.config
  env.dict_path = snow.get_dictionary_path(env)
  env.dict = snow.acquire_tsv and snow.acquire_tsv(env.dict_path) or snow.read_dictionary(env.dict_path)
  env.page_size = config:get_int("menu/page_size") or 5
  if config:get_bool("translator/enable_schema_user_dict") then
    -- 记下方案名，fini 时 engine.schema 已是新方案，见 snow.get_db 的注释
    env.user_dict_name = config:get_string("translator/user_dict_name") or env.engine.schema.schema_id
    env.user_dict = snow.get_db(env.user_dict_name)
  end
end

---@param segment Segment
---@param env Env
function filter.tags_match(segment, env)
  return segment:has_tag("abc")
end

---@param fixed_candidates Candidate[]
---@param free_candidates Candidate[]
function filter.finalize(fixed_candidates, free_candidates)
  ---@type integer
  local free_index = 1
  -- 输出固定的候选
  for j, fixed_candidate in ipairs(fixed_candidates) do
    if fixed_candidate.text == snow.placeholder and free_index <= #free_candidates then
      yield(free_candidates[free_index])
      free_index = free_index + 1
    else
      yield(fixed_candidate)
    end
  end
  -- 输出没有固定的候选
  for i = free_index, #free_candidates do
    yield(free_candidates[i])
  end
end

---@param env FixEnv
---@param input string
function filter.get_customized_list(env, input)
  ---@type string[]
  local fixed_phrases = {}
  local entry = env.dict and env.dict[input]
  if type(entry) == "string" then
    for phrase in entry:gmatch("[^%s]+") do
      table.insert(fixed_phrases, phrase)
    end
  elseif type(entry) == "table" then
    for _, phrase in ipairs(entry) do
      table.insert(fixed_phrases, phrase)
    end
  end
  if not env.user_dict then
    return fixed_phrases
  end
  local max_index = 0
  local da = env.user_dict:query(input .. snow.separator)
  for k, v in da:iter() do
    local word = k:match("\t(.+)$")
    local value = snow.parse(v)
    if not value then
      goto continue
    end
    local _, index = snow.decode(value)
    if index == snow.DISABLE_INDEX then
      goto continue
    elseif index == 0 then
      for i = 1, #fixed_phrases do
        if fixed_phrases[i] == word then
          fixed_phrases[i] = snow.placeholder
          break
        end
      end
    end
    fixed_phrases[index] = word
    if index > max_index then
      max_index = index
    end
    ::continue::
  end
  ---@diagnostic disable-next-line: cast-local-type
  da = nil
  for i = 1, max_index do
    if not fixed_phrases[i] then
      fixed_phrases[i] = snow.placeholder
    end
  end
  return fixed_phrases
end

---@param translation Translation
---@param env FixEnv
function filter.func(translation, env)
  local context = env.engine.context
  local segment = context.composition:toSegmentation():back()
  local input = snow.current(context)
  if not segment or not input then
    for candidate in translation:iter() do
      yield(candidate)
    end
    return
  end
  local full_input = input
  local shape_input = context:get_property("shape_input")
  if shape_input then
    full_input = input .. shape_input
  end
  local fixed_phrases = filter.get_customized_list(env, full_input)
  -- 没有固定候选时直接透传。旧逻辑仍会预取 100 个候选后才输出首项，
  -- 会把复杂翻译器和过滤器的开销无谓放大到每一次按键。
  if #fixed_phrases == 0 then
    for candidate in translation:iter() do
      yield(candidate)
    end
    return
  end
  -- 调笔单字使用独立 Candidate，绝不继承原生 Phrase 的词典条目与学习信息。
  local id = env.engine.schema.schema_id
  local inherited_comment = id == "snow_hedao" or id == "snow_hepin" or id == "snow_huandao"
  local isolated_single = (id == "snow_lanpin" or id == "snow_sanpin")
      and full_input:match("^[bpmfdtnlgkhjqxzcsrywe][aviuo][aviuo]$") ~= nil
  -- 生成固定候选
  ---@type Candidate[]
  local fixed_candidates = {}
  ---@type Candidate[]
  local free_candidates = {}
  local unresolved_fixed = 0
  local placeholder_count = 0
  ---@type boolean[]
  local fixed_resolved = {}
  for _, phrase in ipairs(fixed_phrases) do
    local dummy_candidate = Candidate("fixed", segment.start, segment._end, phrase, snow.fixed_notfound_symbol)
    dummy_candidate.preedit = input
    table.insert(fixed_candidates, dummy_candidate)
    if phrase == snow.placeholder then
      placeholder_count = placeholder_count + 1
      fixed_resolved[#fixed_candidates] = true
    else
      unresolved_fixed = unresolved_fixed + 1
      fixed_resolved[#fixed_candidates] = false
    end
  end
  -- 检查前 100 个候选，如果有与固定候选匹配的就替换，否则就添加到未知候选中
  local seen_candidates = 0
  local max_candidates = 100
  local finalized = false
  for candidate in translation:iter() do
    if finalized then
      yield(candidate)
      goto continue
    elseif seen_candidates == max_candidates or (candidate._end - candidate._start) < input:len() then
      filter.finalize(fixed_candidates, free_candidates)
      finalized = true
      yield(candidate)
      goto continue
    end
    -- 对于一个新的候选，要么加入已知候选，要么加入未知候选
    local is_fixed = false
    for j = 1, #fixed_candidates do
      if candidate.text == fixed_candidates[j].text then
        -- 21×26 查询复用的 Shadow 继承 genuine 展示字段，不能直接写其 comment。
        -- 固顶标记必须能被学习排序、首选后置及用户固顶操作共同识别。
        snow.comment(inherited_comment and candidate:get_genuine() or candidate, snow.fixed_symbol)
        if not (isolated_single and utf8.len(candidate.text) == 1) then
          fixed_candidates[j] = candidate
        end
        if not fixed_resolved[j] then
          fixed_resolved[j] = true
          unresolved_fixed = unresolved_fixed - 1
        end
        is_fixed = true
        break
      end
    end
    if not is_fixed then
      table.insert(free_candidates, candidate)
    end
    seen_candidates = seen_candidates + 1
    -- 固定项都已找到、空位也已有候选可填时，顺序已经完全确定。
    -- 立即输出，避免为了固定首选仍然预取满 100 项才弹出候选框。
    if unresolved_fixed == 0
        and #free_candidates >= placeholder_count then
      filter.finalize(fixed_candidates, free_candidates)
      finalized = true
    end
    ::continue::
  end
  if not finalized then
    filter.finalize(fixed_candidates, free_candidates)
  end
end

---@param env FixEnv
function filter.fini(env)
  env.dict = nil
  if snow.release_tsv then
    snow.release_tsv(env.dict_path)
  end
  env.dict_path = nil
  if env.user_dict then
    env.user_dict = nil
    snow.release_db(env.user_dict_name)
  end
end

return filter
