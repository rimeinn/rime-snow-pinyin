package.path = "./lua/?.lua;./lua/?/init.lua;" .. package.path

package.loaded["snow.snow"] = {
  current = function(context) return context.current end,
  sub = function(value, first, last)
    local finish = utf8.offset(value, last + 1)
    return value:sub(utf8.offset(value, first), finish and finish - 1 or -1)
  end,
}
package.loaded["snow.bihua"] = {
  codes = function() return { "12G" }, true end,
}
rime_api = { regex_match = function() return false end }

local filter = require "snow.shape_filter"
local context = {
  current = "bkxh",
  composition = { toSegmentation = function()
    return { back = function() return nil end }
  end },
}
local env = {
  engine = { schema = { schema_id = "snow_landao" }, context = context },
  shape_elements = { lookup = function(_, char)
    return ({ ["甲"] = "rs", ["乙"] = "tu", ["丙"] = "vw", ["丁"] = "xy", ["戊"] = "zr" })[char]
  end },
  shape_mapping = { r = "a", s = "i", t = "b", u = "o", v = "c", w = "u", x = "d", y = "e", z = "f" },
  jiandao_shape_cache = {},
  pair_standard_order = "12", three_word_order = "231", four_word_order = "24",
}

local function active_state(current)
  return {
    id = "snow_landao",
    current = current,
    is_pinyin = false,
    show_chaifen = false,
    initial_pair = false,
    jiandao_active = true,
  }
end

local match, _, comment = filter.handle_candidate("甲乙", "ab", env, active_state("bkxh"))
assert(match and comment == "", "fully consumed two-character auxiliaries must not keep a completion hint")
assert(not filter.handle_candidate("甲乙", "ba", env, active_state("bkxh")), "reverse B order must not match")

context.current = "xyz"
match, _, comment = filter.handle_candidate("甲乙丙", "bca", env, active_state("xyz"))
assert(match and comment == "", "fully consumed three-character auxiliaries must not keep a completion hint")

context.current = "xyzw"
match, _, comment = filter.handle_candidate("甲乙丙丁", "bd", env, active_state("xyzw"))
assert(match and comment == "", "fully consumed four-character auxiliaries must not keep a completion hint")
assert(not filter.handle_candidate("甲乙丙丁戊", "df", env, active_state("xyzw")),
  "four-initial auxiliary must not match an incomplete five-character completion")
match = filter.handle_candidate("甲乙", "ab", env, active_state("xyzw"))
assert(match, "four-letter two-character full code must remain matchable under auxiliary")

context.current = "xyzwp"
match, _, comment = filter.handle_candidate("甲乙丙丁戊", "df", env, active_state("xyzwp"))
assert(match and comment == "", "fully consumed long-word auxiliaries must not keep a completion hint")
assert(not filter.handle_candidate("甲乙丙丁戊", "ab", env, active_state("xyzwp")),
  "five-character Keytao must not use legacy 1-2 order")

context.current = "b"
match, _, comment = filter.handle_candidate("甲乙", "bo", env, active_state("b"))
assert(match and comment == "", "630 shorthand must keep its separate second-character rule")

local sanpin_state = {
  id = "snow_lanpin",
  current = "bkxh",
  sanpin_initial_pair = false,
  sanpin_passthrough = false,
}
match, _, comment = filter.handle_candidate("甲", "vi", {}, sanpin_state)
assert(match and comment == "Vi", "笔画提示独立从大写开始，横竖仍映射为 vi")
assert(not filter.handle_candidate("甲", "iv", {}, sanpin_state),
  "Three-Code B2 must not reuse the IV tone-key order for horizontal-vertical strokes")
for _, id in ipairs({ "snow_lanpin", "snow_sanpin" }) do
  for _, current in ipairs({ "bk", "bki" }) do
    local accepted, prompt, hint = filter.handle_candidate("甲", "1ai", env,
      { id = id, current = current, sanpin_passthrough = false })
    local shown = "Ai"
    assert(accepted and prompt == " 部 " .. shown and hint == shown .. " rs",
      id .. ": 独立部首提示始终从大写开始，不继承前面的声调序号")
  end
end

local tone_env = {
  pinyin = { lookup = function(_, char)
    return ({ ["甲"] = "x1", ["乙"] = "y2", ["丙"] = "z3", ["丁"] = "w4", ["戊"] = "q1" })[char] or ""
  end },
}
sanpin_state.current = "bx"
match, _, comment = filter.handle_candidate("甲", "", tone_env, sanpin_state)
assert(match and comment == "调 I", "two-code character must hint its next tone key")

tone_env.memory = { decode = function() return { "x4" } end }
local exact_candidate = {
  get_genuine = function()
    return { to_phrase = function() return { entry = { code = "ignored" } } end }
  end,
}
match, _, comment = filter.handle_candidate("甲", "", tone_env, sanpin_state, exact_candidate)
assert(match and comment == "调 A", "candidate spelling must override polyphonic fallback tones")
tone_env.memory = nil

sanpin_state.current = "xyz"
match, _, comment = filter.handle_candidate("甲乙丙", "", tone_env, sanpin_state)
assert(match and comment == "调 V₂i₁",
  "three-initial word must hint the next two tones in 2-1-3 order")

local classic_state = {
  id = "snow_sanpin",
  current = "xyzw",
  sanpin_initial_pair = false,
  sanpin_passthrough = true,
}
match, _, comment = filter.handle_candidate("甲乙丙丁", "", tone_env, classic_state)
assert(match and comment == "调 V₂u₃",
  "classic four-initial word must use the schema's IVUAO tone keys in 2-3 order")

sanpin_state.current = "xyzwp"
match, _, comment = filter.handle_candidate("甲乙丙丁戊", "", tone_env, sanpin_state)
assert(match and comment == "调 A₄i₅",
  "five-initial word must hint PL tones in 4-5 order")

print("shape_filter Keytao word-order tests passed")

-- 三条普通词形辅路径共用实际辅序，补辅后只提示剩余码，字位不能从头重排。
for _, layout in ipairs({
  { id = "snow_landao", pair = "12", four = "23", pair_hint = "形 A₁b₂", pair_key = "a", pair_next = "形 B₂", four_key = "b", four_next = "形 C₃" },
  { id = "snow_jiandao", pair = "12", four = "24", pair_hint = "形 A₁b₂", pair_key = "a", pair_next = "形 B₂", four_key = "b", four_next = "形 D₄" },
  { id = "snow_liandao", pair = "21", four = "14", pair_hint = "形 B₂a₁", pair_key = "b", pair_next = "形 A₁", four_key = "a", four_next = "形 D₄" },
}) do
  local id = layout.id
  local layout_env = setmetatable({ pair_standard_order = layout.pair,
    three_word_order = "231", four_word_order = layout.four }, { __index = env })
  local state = active_state("xyz")
  state.id = id
  for _, case in ipairs({
    { "甲乙", "xy", "", layout.pair_hint },
    { "甲乙", "xy", layout.pair_key, layout.pair_next },
    { "甲乙丙", "xyz", "", "形 B₂c₃" },
    { "甲乙丙", "xyz", "b", "形 C₃a₁" },
    { "甲乙丙", "xyz", "bc", "形 A₁" },
    { "甲乙丙", "xyz", "bca", "" },
    { "甲乙丙丁", "xyzw", layout.four_key, layout.four_next },
    { "甲乙丙丁戊", "xyzwp", "d", "形 F₅" },
  }) do
    state.current = case[2]
    local accepted, _, hint = filter.handle_candidate(case[1], case[3], layout_env, state)
    assert(accepted and hint == case[4], id .. ": " .. case[2] .. "+" .. case[3] .. " => " .. hint)
  end
end

-- 用仓库实际拆分及形辅映射复现「sdfu」三字词加一辅，而非手造通用路径。
local mapping = {}
for line in io.lines("lua/snow/radical_jiandao.txt") do
  local radical, code = line:match("^([^\t]+)\t([^\t]+)")
  if radical then mapping[radical] = code end
end
local radicals = {}
for line in io.lines("snow_landao_chaifen.dict.yaml") do
  local character, parts = line:match("^([^\t]+)\t([^\t]+)")
  if character then radicals[character] = parts end
end
local real_env = {
  shape_elements = { lookup = function(_, character) return radicals[character] or "" end },
  shape_mapping = mapping, jiandao_shape_cache = {},
  pair_standard_order = "12", three_word_order = "231", four_word_order = "23",
}
for _, case in ipairs({
  { "", "形 U₂u₃" }, { "u", "形 U₃v₁" }, { "uu", "形 V₁" },
  { "uuv", "" }, { "uu", "形 V₁" }, { "u", "形 U₃v₁" },
}) do
  local accepted, _, hint = filter.handle_candidate("三等分", case[1], real_env, active_state("sdf"))
  assert(accepted and hint == case[2], "sdf" .. case[1] .. ": " .. hint)
end
print("普通形辅提示：二／三／四／多字词、已输入辅码推进及真实 sdfu 路径通过")
