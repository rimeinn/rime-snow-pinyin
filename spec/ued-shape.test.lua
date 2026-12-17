package.path = "./lua/?.lua;./lua/?/init.lua;" .. package.path
package.loaded["snow.snow"] = {
  kAccepted = 1, kNoop = 2,
  sub = function(text, first, last)
    local start = utf8.offset(text, first)
    local finish = utf8.offset(text, last + 1)
    return text:sub(start, finish and finish - 1 or -1)
  end,
}
local filter = require "snow.shape_filter"
local navigator = require "snow.code_navigator"
local env = {
  shape_mapping = {},
  jiandao_shape_cache = {
    ["输"] = "vaiv", ["入"] = "uo", ["法"] = "avoa",
    ["人"] = "i", ["工"] = "viv", ["智"] = "uvoi", ["能"] = "aoua",
  },
  pair_standard_order = "12", three_word_order = "231", four_word_order = "23",
  pair_aux_cache = {}, pair_aux_cache_size = 0,
  engine = { schema = { schema_id = "snow_landao" } },
}
local state = { id = "snow_landao", current = "krf", is_pinyin = false, jiandao_active = true, show_chaifen = false }
for _, id in ipairs({ "snow_landao", "snow_jiandao", "snow_liandao" }) do
  state.id = id
  state.current = "xg"
  for _, text in ipairs({ "v", "V", "7" }) do
    assert(filter.handle_candidate(text, "", env, state))
    assert(not filter.handle_candidate(text, "v", env, state))
    assert(not filter.handle_candidate(text, "vvii", env, state))
    assert(filter.handle_candidate(text, "v", env, state, { comment = "📌", type = "table" }))
    assert(filter.handle_candidate(text, "v", env, state, { comment = "📍", type = "table" }))
  end
  -- 无形码的汉字仍按既有合同放行，不能把修复扩大到全部未知字符。
  assert(filter.handle_candidate("𠮷", "v", env, state))
end
-- 声笔放行分支须保留物理辅键提示，且不按普通形码重新过滤。
for _, id in ipairs({ "snow_landao", "snow_jiandao", "snow_liandao", "snow_lanpin", "snow_sanpin" }) do
  for _, key in ipairs({ "a", "v", "i", "u", "o" }) do
    local accepted, prompt = filter.handle_candidate("把", key, env,
      { id = id, current = "b" }, { comment = "📌" })
    local tone = id == "snow_lanpin" or id == "snow_sanpin"
    assert(accepted and prompt == (tone and " 调 " or ((id == "snow_lanpin" or id == "snow_sanpin") and " 笔 " or " 形 ")) .. key:upper(), id .. ": " .. key)
  end
end
state.id = "snow_landao"
state.current = "krf"
assert(filter.handle_candidate("输入法", "uav", env, state))
assert(not filter.handle_candidate("输入法", "uva", env, state))
state.current = "rgen"
assert(filter.handle_candidate("人工智能", "vu", env, state))
assert(not filter.handle_candidate("人工智能", "va", env, state))
for _, case in ipairs({
  { "snow_landao", "erfuav", 3, { 6, 4, 5 } },
  { "snow_landao", "rgknvu", 4, { 1, 5, 6, 4 } },
  { "snow_lanpin", "erfaiu", 3, { 5, 4, 6 } },
  { "snow_lanpin", "tkdlva", 4, { 6, 5, 3, 4 } },
}) do
  local actual = navigator.logical_positions(case[2], case[3], case[1])
  assert(table.concat(actual, ",") == table.concat(case[4], ","), case[1] .. " " .. case[2])
end
print("10aaf1dda23f：兰道 12/231/23 形辅过滤及兰道、兰拼（12/213/21）字位导航通过")

-- 声辅辅固定词的已输入辅码和字位说明不能漏掉；普通候选不借用固定槽解释。
for _, id in ipairs({ "snow_landao", "snow_jiandao", "snow_liandao", "snow_lanpin", "snow_sanpin" }) do
  local tone = id == "snow_lanpin" or id == "snow_sanpin"
  local state = { id = id, current = tone and "buo" or "b" }
  local accepted, prompt, hint, compact = filter.handle_candidate("甲乙", tone and "" or "uo", env, state,
      { type = "fixed", comment = "📍" })
  local label = tone and "调笔" or "形"
  assert(accepted and compact and prompt == " " .. label .. " Uo" and hint == label .. " U₂o₂", id)
end
for _, id in ipairs({ "snow_lanpin", "snow_sanpin" }) do
  local accepted, prompt = filter.handle_candidate("把", "", env,
      { id = id, current = "buo" }, { type = "fixed", comment = "📍" })
  assert(accepted and prompt == " 调 U 笔 O", id .. ": 调笔单字两组辅码沿用同一序号")
end
local accepted, _, hint = filter.handle_candidate("称得上", "", env,
    { id = "snow_lanpin", current = "pvo" }, { type = "fixed", comment = "📍" })
assert(accepted and hint == "调 V₂o₃", "兰拼声辅辅多字词按第二、三字取调")
assert(not filter.handle_candidate("输入法", "uu", env,
    { id = "snow_landao", current = "b", jiandao_active = true }, { type = "fixed", comment = "📍" }),
  "固定词说明只能在原筛选通过后添加，不能放行不匹配的形辅")

for _, id in ipairs({ "snow_lanpin", "snow_sanpin" }) do
  for _, key in ipairs({ "a", "v", "i", "u", "o" }) do
    local accepted, prompt = filter.handle_candidate("把", "", env,
      { id = id, current = "b" .. key }, { comment = "📌" })
    assert(accepted and prompt == " 调 " .. key:upper(), id .. ": embedded " .. key)
  end
end

-- b+轻声键本轮分配为轻声字，c+同键则按首笔补位；不能把整列固定视为笔画。
for _, id in ipairs({ "snow_lanpin", "snow_sanpin" }) do
  for _, embedded in ipairs({ false, true }) do
    local accepted, prompt = filter.handle_candidate("曾", embedded and "" or "o", env,
      { id = id, current = embedded and "co" or "c" }, { comment = "📌" })
    assert(accepted and prompt == " 笔 O", id .. ": 点起笔补位须显示笔画")
  end
end
