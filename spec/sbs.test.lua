package.path = "./lua/?.lua;" .. package.path

local sbs = require "snow.sbs"
local cache_query = require "snow.sbs_query"
-- librime-lua 的 Shadow 继承展示字段，但只允许给 genuine Phrase 写入。
ShadowCandidate = function(candidate, kind)
  return setmetatable({ type = kind, _start = candidate._start, _end = candidate._end,
    quality = candidate.quality, text = candidate.text }, {
    __index = function(_, key)
      if key == "get_genuine" then return function() return candidate end end
      if key == "comment" or key == "preedit" then return candidate[key] end
    end,
    __newindex = function(self, key, value)
      if key ~= "comment" and key ~= "preedit" then rawset(self, key, value) end
    end,
  })
end
local initials, auxiliaries = "bpmfdtnlgkhjqwvxrzcsy", "aeuio"
local function route(input, length, proxy, suffix)
  local actual_length, actual_proxy, actual_suffix = sbs.route(input, initials, auxiliaries)
  assert(actual_length == length and actual_proxy == proxy and actual_suffix == suffix, input)
end
route("bef", 3, "B?F", "e")
route("befo", 3, "B?F", "eo")
route("befoau", 3, "B?F", "eoau")
route("befg", 4, "B?FG", "e")
route("befgoa", 4, "B?FG", "eoa")
for _, input in ipairs({ "be", "bpf", "aef", "beF", "befoaue", "befoag", "befgaX" }) do
  assert(sbs.route(input, initials, auxiliaries) == nil, input)
end
assert(sbs.codes({ { "oa" }, { "eu" }, { "ia" } }, 3)[1] == "eoui")
assert(sbs.codes({ { "oa" }, { "eu" }, { "ia" }, { "au" } }, 4)[1] == "eoa")
assert(sbs.codes({ { "oa" }, { "e" }, { "ia" } }, 3)[1] == "eo",
  "missing second auxiliary must stop before the third character, without padding or sliding")
local variants = sbs.codes({ { "o" }, { "ea", "eu" }, { "i" } }, 3)
assert(#variants == 2 and variants[1] == "eoai" and variants[2] == "eoui")

local prepared = 0
package.loaded["snow.snow"] = {
  prepare = function(candidate, proxy)
    prepared = prepared + 1
    candidate._end = candidate._start + #proxy:gsub("[ ?~]", "")
    return candidate
  end,
  comment = function(candidate, comment)
    candidate.comment = candidate.comment == "" and comment or candidate.comment .. " " .. comment
  end,
}
package.loaded["snow.vacancy"] = { is_empty = function(code) return code == "fg" end }
package.loaded["snow.bihua"] = { codes = function(character)
  return character == "乙" and { "34", "51" } or { "1" }
end }
package.loaded["snow.candidate_priority"] = {
  better_across_routes = function(a, b) return a.quality > b.quality end,
}
local translator = require "snow.shenyun"
local decodes = 0
local env = {
  engine = { context = { get_property = function() return "" end } },
  initial_keys = initials, final_keys = "abcdefghijklmnopqrstuvwxyz", auxiliary_keys = auxiliaries,
  auxiliary_mode = "shape", pair_standard_order = "12", auxiliary_cache = {}, shape_cache = {},
  shape_elements = { lookup = function(_, c) return c end },
  shape_mapping = { ["甲"] = "oa", ["乙"] = "vu", ["丙"] = "ia", ["丁"] = "au" },
  memory = { decode = function(_, code) decodes = decodes + 1; return code end },
}
local emitted, queries = {}, {}
yield = function(candidate) emitted[#emitted + 1] = candidate end
local function query(input, sources)
  emitted, queries = {}, {}
  env.sbs_cache = cache_query.new()
  env.translator = { query = function(_, proxy)
    queries[#queries + 1] = proxy
    local rows, index = sources[proxy] or {}, 0
    return { iter = function() return function()
      index = index + 1
      local row = rows[index]
      if not row then return nil end
      local candidate = { text = row[1], _start = 2, _end = 2 + (row[3] or #proxy),
        quality = row[2] or 1, type = "phrase", comment = "", preedit = proxy }
      candidate.get_genuine = function(self) return self end
      candidate.to_phrase = function() return { entry = { code = row[4] or { "jia3", "yi2", "bing1", "ding1" } } } end
      return candidate
    end end }
  end }
  translator.func(input, { start = 2, _end = 2 + #input }, env)
end
query("bef", { ["be f"] = { { "二字", 2 } }, ["B?F"] = { { "甲乙丙", 1 } } })
assert(#emitted == 2 and emitted[1].text == "二字" and emitted[2].text == "甲乙丙")
assert(emitted[1].preedit == "be f", "two-word B remains the first character's final")
assert(emitted[2]._end == 5 and emitted[2].preedit == "b E f")
assert(emitted[2].comment:find("形 ", 1, true))
-- 同一骨架连续补 0、1、2、3 辅和退格，必须刷新显示但不污染原生长度与质量。
for _, case in ipairs({
  { "befo", "b E f 形 O", "形 U₂i₃" },
  { "befou", "b E f 形 Ou", "形 I₃" },
  { "befoui", "b E f 形 OuI", "" },
  { "befou", "b E f 形 Ou", "形 I₃" },
  { "bef", "b E f", "形 O₁u₂" },
}) do
  emitted = {}
  translator.func(case[1], { start = 2, _end = 2 + #case[1] }, env)
  assert(#emitted >= 1 and emitted[#emitted].text == "甲乙丙", case[1])
  local candidate = emitted[#emitted]
  assert(candidate.preedit == case[2], case[1] .. ": " .. candidate.preedit)
  assert(candidate.comment == case[3], case[1] .. ": " .. candidate.comment)
  assert(candidate._end == 2 + #case[1] and candidate:get_genuine()._end == 5)
end
query("befo", { ["be fo"] = { { "二字", 2 } }, ["B?F"] = { { "甲乙丙", 1 } } })
assert(#emitted == 2 and emitted[2].text == "甲乙丙", "fourth B continues three-word branch alongside full two-word code")
assert(emitted[1].preedit == "be fo" and emitted[2].preedit == "b E f 形 O",
  "the same physical key must follow the selected word's route")
query("befoo", { ["be fo"] = { { "甲乙" } } })
assert(#emitted == 1 and emitted[1].preedit == "be fo 形 O")
query("befooe", { ["be fo"] = { { "甲乙" } } })
assert(#emitted == 1 and emitted[1].preedit == "be fo 形 Oe")
query("befoui", { ["B?F"] = { { "甲乙丙" }, { "甲乙丙丁", 1 }, { "短", 1, 1 } } })
assert(#emitted == 1 and emitted[1].text == "甲乙丙" and emitted[1]._end == 8)
query("befgoa", { ["B?FG"] = { { "甲乙丙丁" }, { "甲乙丙", 1 }, { "长词补全候选", 1 } } })
assert(#emitted == 1 and emitted[1].text == "甲乙丙丁" and emitted[1]._end == 8)
assert(emitted[1].preedit == "b E f g 形 Oa")
assert(emitted[1].comment == "", "all 214 auxiliaries already consumed")
query("befoua", { ["B?F"] = { { "甲乙丙" } } })
assert(#emitted == 0, "wrong final auxiliary must remove the target")
query("befg", { ["B?F"] = { { "甲乙丙" } }, ["B?FG"] = { { "甲乙丙丁" } } })
assert(#emitted == 1 and emitted[1].text == "甲乙丙丁", "fourth S switches to four-character route")
assert(emitted[1].preedit == "b E f g")
emitted = {}
translator.func("befgo", { start = 2, _end = 7 }, env)
assert(#emitted == 1 and emitted[1].preedit == "b E f g 形 O")
query("bofoui", { ["B?F"] = { { "甲乙丙" } } })
assert(#emitted == 0, "second-key auxiliary is mandatory")

-- Tone mode must use the word's real reading, then the same character's allowed first stroke.
env.auxiliary_mode, env.auxiliary_cache = "tone", {}
query("befuui", { ["B?F"] = { { "甲乙丙" } } })
local decoded_once = decodes
assert(#emitted == 1 and emitted[1].text == "甲乙丙")
assert(emitted[1].preedit == "b E f 调笔 UuI")
for _, case in ipairs({
  { "bef", "b E f" }, { "befu", "b E f 调笔 U" },
  { "befuu", "b E f 调笔 Uu" }, { "befuui", "b E f 调笔 UuI" },
}) do
  emitted = {}
  translator.func(case[1], { start = 2, _end = 2 + #case[1] }, env)
  assert(#emitted == 1 and emitted[1].preedit == case[2], case[1])
end
assert(decodes == decoded_once, "重复补辅和退格不能反复解码同一候选的实际读音")
query("bef", { ["B?F"] = {
  { "甲乙丙", 1, nil, { "jia3", "yi2", "bing1" } },
  { "甲乙丙", 1, nil, { "jia3", "yi1", "bing1" } },
} })
emitted = {}
translator.func("bif", { start = 2, _end = 5 }, env)
assert(#emitted == 1, "同文多音词必须按各自原生读音筛选，不能借用另一条记录的辅码")
local before_replay = decodes
emitted = {}
translator.func("bef", { start = 2, _end = 5 }, env)
assert(#emitted == 1 and decodes == before_replay)
env.auxiliary_cache = {}
query("befuai", { ["B?F"] = { { "甲乙丙" } } })
assert(#emitted == 1, "the other permitted first stroke must also be available")
env.auxiliary_cache = {}
query("bifoui", { ["B?F"] = { { "甲乙丙" } } })
assert(#emitted == 0, "a different tone must not match the same polyphonic text through a different reading")

-- The exact-length SBS route must use its own native translator; ordinary and long-word
-- routes keep their original translator and completion settings.
local exact_queries, ordinary_queries = 0, 0
env.sbs_translator = { query = function(_, proxy)
  exact_queries = exact_queries + 1
  assert(proxy == "B?F")
  return nil
end }
query("bef", {})
assert(exact_queries == 1 and #queries == 1 and queries[1] == "be f")
env.translator = { query = function() ordinary_queries = ordinary_queries + 1 end }
translator.func("bn", { start = 0, _end = 2 }, env)
assert(exact_queries == 1 and ordinary_queries == 1)
print("SBS: 2123/214, partial pairs, merged native candidates, full consumption, tone/stroke variants and vacancy independence passed")
