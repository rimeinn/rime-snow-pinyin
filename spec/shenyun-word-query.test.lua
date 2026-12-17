package.path = "./lua/?.lua;" .. package.path
local cache_query = require "snow.sbs_query"
package.loaded["snow.snow"] = {
  prepare = function(candidate, proxy)
    candidate._end = candidate._start + #proxy:gsub("[ ?~]", "")
    candidate.quality = candidate.quality - 1
    return candidate
  end,
  comment = function(candidate, comment) candidate.comment = comment end,
  table_from_tsv = function() return {} end,
}
package.loaded["snow.bihua"] = {
  codes = function() return { "1" } end,
  release_strokes = function() end,
}
package.loaded["snow.vacancy"] = { is_empty = function(code) return code == "fg" or code == "ge" or code == "go" end }
package.loaded["snow.candidate_priority"] = { better_across_routes = function(a, b) return a.quality > b.quality end }
ShadowCandidate = function(candidate, kind)
  return setmetatable({ text = candidate.text, type = kind, _start = candidate._start,
    _end = candidate._end, quality = candidate.quality }, {
    __index = function(_, key)
      if key == "get_genuine" then return function() return candidate end end
      return candidate[key]
    end,
    __newindex = function(self, key, value)
      if key ~= "comment" and key ~= "preedit" then rawset(self, key, value) end
    end,
  })
end
local translator = require "snow.shenyun"
local queries, raw, emitted, decoded = {}, {}, {}, 0
local last_candidate
local internal = false
local env = {
  engine = { context = { get_property = function(_, name)
    return name == "snow_append_query" and internal and "1" or ""
  end } },
  initial_keys = "bpmfdtnlgkhjqwvxrzcsy", final_keys = "abcdefghijklmnopqrstuvwxyz",
  auxiliary_keys = "aeuio", auxiliary_mode = "shape", pair_standard_order = "12",
  three_word_order = "12", four_word_order = "24", auxiliary_cache = {}, shape_cache = {},
  shape_elements = { lookup = function(_, character) return character end },
  shape_mapping = { ["甲"] = "oa", ["乙"] = "vu", ["丙"] = "ia", ["丁"] = "au" },
  memory = { decode = function(_, code) decoded = decoded + 1; return code end },
  word_cache = cache_query.new(3), sbs_cache = cache_query.new(),
}
local sources = {
  ["f g"] = { { "甲", 1 }, { "甲乙" }, { "不是" } },
  ["be f"] = { { "甲乙" } },
  ["be fo"] = { { "甲乙" } },
  ["b f g"] = { { "甲乙丙" } },
  ["b f gp"] = { { "甲乙丙" } },
  ["BFGN"] = { { "甲乙丙丁" }, { "甲乙丙丁长词", nil, nil, "completion" } },
  ["B F G N"] = { { "甲乙丙丁" } },
  ["bf gn"] = { { "甲乙" } },
  ["b f gn"] = { { "甲乙丙" } },
}
env.translator = { query = function(_, proxy, segment)
  queries[proxy] = (queries[proxy] or 0) + 1
  local rows = sources[proxy]
  if not rows then return nil end
  local index = 0
  return { iter = function() return function()
    index = index + 1
    local row = rows[index]
    if not row then return nil end
    local candidate = { text = row[1], type = row[4] or "phrase", _start = segment.start,
      _end = segment.start + (row[2] or #proxy), quality = 10,
      comment = "native", preedit = proxy }
    candidate.get_genuine = function(self) return self end
    candidate.to_phrase = function() return { entry = { code = row[3] or { "jia3", "yi2", "bing1", "ding1" } } } end
    raw[#raw + 1] = candidate
    return candidate
  end end }
end }
yield = function(candidate)
  last_candidate = candidate
  -- 记录当次展示；后续查询会恢复 genuine 的展示字段。
  emitted[#emitted + 1] = { text = candidate.text, type = candidate.type,
    _end = candidate._end, quality = candidate.quality, preedit = candidate.preedit, comment = candidate.comment }
end
local function check(input, text, preedit)
  emitted = {}
  translator.func(input, { start = 2, _end = 2 + #input }, env)
  assert(#emitted == 1 and emitted[1].text == text, input)
  assert(emitted[1]._end == 2 + #input and emitted[1].quality == 9, input .. ": raw length/quality was mutated")
  if preedit then assert(emitted[1].preedit == preedit, input .. ": " .. tostring(emitted[1].preedit)) end
  return emitted[1]
end
check("fg", "甲乙", "f g")
check("fge", "甲乙", "f g 形 E")
check("fgeuoa", "甲乙", "f g 形 EuOa")
assert(check("fg", "甲乙").comment == "声声形 E₂u₂", "退格不得残留已耗尽的提示")
assert(queries["f g"] == 1, "声声补辅及退格只能打开一次原生查询，且前缀不能截断后续完整词")
assert(check("bef", "甲乙", "be f").type == "short_pair", "ABA 二字简词必须保留原类别")
check("bef", "甲乙", "be f")
assert(queries["be f"] == 1 and queries["be fo"] == nil, "ABA 与标准全码不能共用不同代理的候选")
check("befooe", "甲乙", "be fo 形 Oe")
check("befoo", "甲乙", "be fo 形 O")
check("befo", "甲乙", "be fo")
assert(queries["be fo"] == 1, "标准二字词补辅必须复用原代理")
check("bfg", "甲乙丙", "b f g")
check("bfgoe", "甲乙丙", "b f g 形 Oe")
check("bfgo", "甲乙丙", "b f g 形 O")
assert(queries["b f g"] == 1, "AAA 与空桶 AAA+B 应复用同一代理，但各自筛选前缀")
check("bfgpoe", "甲乙丙", "b f gp 形 Oe")
check("bfgpo", "甲乙丙", "b f gp 形 O")
assert(queries["b f gp"] == 1, "AAAU 补辅不能改变原生代理")
check("bfgnea", "甲乙丙丁", "b f g n 形 Ea")
check("bfgne", "甲乙丙丁", "b f g n 形 E")
assert(queries["B F G N"] == 1)
assert(queries["bf gn"] == 1 and queries["b f gn"] == 1,
  "三条竞争词路必须同时留存，否则 AUAU、AAAU 和 AAAA 会在补辅／退格时互相驱逐")
emitted = {}
translator.func("bfgn", { start = 2, _end = 6 }, env)
assert(#emitted == 4 and emitted[4].text == "甲乙丙丁长词", "裸四声母仍须查询原生长词补全并与二三字词合流")
assert(queries["BFGN"] == 1, "裸四声母和补辅的代理不同，不得混用")

-- 无辅码的内部菜单绕过提示计算，不能让它的前缀命中污染普通查询。
cache_query.clear(env.word_cache)
env.auxiliary_mode, env.auxiliary_cache = "tone", {}
sources["f g"] = {
  { "甲乙", nil, { "jia3", "yi2" } },
  { "甲乙", nil, { "jia3", "yi1" } },
}
internal = true
local before = decoded
check("fg", "甲乙")
assert(decoded == before, "内部无辅码查询不应为提示解码")
internal = false
check("fgeeue", "甲乙", "f g 调笔 EeUe")
check("fgieue", "甲乙", "f g 调笔 IeUe")
local after = decoded
assert(after == before + 2, "同文不同读音必须各解码一次，不能按文本合并")
check("fge", "甲乙", "f g 调笔 E")
check("fgieue", "甲乙")
assert(decoded == after, "不同辅码前缀与退格必须复用各原生条目的实际读音")
for _, candidate in ipairs(raw) do
  if candidate.text == "甲乙" then assert(candidate.quality == 10, "缓存不得污染原生质量") end
end

-- 固顶过滤器必须把标记写到 Shadow 继承的 genuine 展示字段。
-- 否则首选后置会把固定首选当作普通词，破坏学习后的第二候选位置。
local snow = require "snow.snow"
snow.fixed_symbol, snow.fixed_notfound_symbol, snow.placeholder = "📌", "📍", "占位"
snow.current = function() return "fgeeue" end
Candidate = function(kind, first, last, text, comment)
  return { type = kind, _start = first, _end = last, text = text, comment = comment }
end
local fix = require "snow.fix"
for _, schema in ipairs({ "snow_hedao", "snow_hepin", "snow_huandao" }) do
  check("fgeeue", "甲乙")
  local selected = last_candidate
  local pending = selected
  fix.func({ iter = function() return function()
    local result = pending; pending = nil; return result
  end end }, {
    dict = { fgeeue = { "甲乙" } },
    engine = { schema = { schema_id = schema }, context = {
      get_property = function() return "" end,
      composition = { toSegmentation = function() return {
        back = function() return { start = 2, _end = 8 } end,
      } end },
    } },
  })
  assert(selected.comment:find("📌", 1, true), schema .. ": 固顶标记不能丢在只读 Shadow 上")
  check("fgeeue", "甲乙")
  assert(not last_candidate.comment:find("📌", 1, true), "复用原生候选必须清理上次下游写入的固定标记")
end

-- 真实 init/fini 接线：上屏、删词更新原生权重，销毁时释放两个缓存。
local callbacks, disconnected = {}, 0
local notifier = { connect = function(_, callback)
  callbacks[#callbacks + 1] = callback
  return { disconnect = function() disconnected = disconnected + 1 end }
end }
env.engine.context.commit_notifier, env.engine.context.delete_notifier = notifier, notifier
env.engine.schema = { schema_id = "snow_hedao", config = {
  get_string = function() return nil end, get_list = function() return nil end,
} }
Component = { Translator = function() return env.translator end }
Memory = function() return env.memory end
Projection = function() return {} end
ReverseLookup = function() return {} end
rime_api = { get_user_data_dir = function() return "." end }
translator.init(env)
assert(env.word_cache.maximum_entries == 3 and env.sbs_cache.maximum_entries == 2)
for _, callback in ipairs(callbacks) do
  env.word_cache.entries.test, env.sbs_cache.entries.test = {}, {}
  callback()
  assert(next(env.word_cache.entries) == nil and next(env.sbs_cache.entries) == nil)
end
translator.fini(env)
assert(disconnected == 2 and env.word_cache == nil and env.sbs_cache == nil)
print("普通词查询：AA/AUAU/AAA/AAA+B/AAAU/AAAA 补辅复用、异读隔离、补全及学习失效通过")
