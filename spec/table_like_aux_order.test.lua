package.path = "./lua/?.lua;./lua/?/init.lua;" .. package.path

package.loaded["snow.snow"] = {
  prepare = function(candidate) return candidate end,
}
package.loaded["snow.vacancy"] = {}

utf8 = { len = string.len }
rime_api = { regex_match = function() return true end }
yield = function() end

local table_like = require "snow.table_like"

local function empty_translation()
  return { iter = function() return function() return nil end end }
end

local queries = {}
local translator = {
  query = function(_, proxy)
    table.insert(queries, proxy)
    return empty_translation()
  end,
}

local context = {
  get_option = function() return true end,
  composition = { toSegmentation = function()
    return { get_at = function() return nil end }
  end },
}
local env = {
  translator = translator,
  pattern = "",
  pattern2 = "",
  preserve_t12_proxy_quality = false,
  pair_standard_order = "12",
  engine = { context = context },
}
local segment = { start = 0, _end = 6 }

table_like.t12.func("btxki", segment, env)
assert(queries[#queries] == "bti xk", "two-character first auxiliary must belong to the first character")

queries = {}
table_like.t12.func("btxkiu", segment, env)
assert(queries[#queries] == "bti xku", "two-character full code must assign tones first, second")

queries = {}
table_like.jianpin.func("erfaiu", segment, env)
assert(queries[1] == "e?ir?af?u", "three-character tone order must be second, first, third")

queries = {}
table_like.jianpin.func("wmxsui", segment, env)
assert(queries[1] == "wm?ux?is", "four-character tone order must start with second, third")

queries = {}
table_like.jianpin.func("wmxsuiu", segment, env)
assert(queries[1] == "wm?ux?is", "four-character tone order must ignore auxiliaries beyond two")

env.four_word_order = "21"
queries = {}
table_like.jianpin.func("wmxsui", segment, env)
assert(queries[1] == "w?im?uxs", "10aaf1dda23f lanpin four-character tone order 21 must assign second, first")

queries = {}
table_like.jianpin.func("wmxsuiu", segment, env)
assert(queries[1] == "w?im?uxs", "10aaf1dda23f lanpin four-character tone order 21 must ignore auxiliaries beyond two")
env.four_word_order = nil

queries = {}
table_like.jianpin.func("kxfkgui", segment, env)
assert(queries[1] == "kxfk?ug?i", "five-character tone order must use PL (4th, 5th)")

queries = {}
table_like.jianpin.func("kxfkghui", segment, env)
assert(queries[1] == "kxfkg?uh?i", "six-character tone order must use PL (5th, 6th)")

queries = {}
table_like.jianpin.func("kxfkguia", segment, env)
assert(queries[1] == "kxfk?ug?i", "five-character tone order must ignore auxiliaries beyond two")

local selected = { get_genuine = function() return { type = "sanpin_partial" } end }
local previous = { _end = 2, get_selected_candidate = function() return selected end }
context.composition = { toSegmentation = function()
  return { get_at = function() return previous end }
end }
queries = {}
table_like.t12.func("xkiu", { start = 2, _end = 6 }, env)
assert(queries[1] == "xku", "selected-first continuation must skip the retained first-character tone")

print("table_like auxiliary-order tests passed")

-- 保持查询代理与实际编码不变，仅统一真实候选的辅码展示。
utf8.len = function(text) local _, count = text:gsub("[^\128-\191]", ""); return count end
context.composition = { toSegmentation = function() return { get_at = function() return nil end } end }
package.loaded["snow.snow"].prepare = function(candidate, proxy)
  candidate._end = candidate._start + #proxy:gsub("[ ?~]", "")
  return candidate
end
local emitted = {}
local text = "甲"
env.translator = { query = function(_, proxy, current_segment)
  local done = false
  return { iter = function() return function()
    if done then return nil end
    done = true
    local candidate = { text = text, type = "phrase", _start = current_segment.start,
      _end = current_segment.start + #proxy, quality = 1 }
    candidate.get_genuine = function(self) return self end
    return candidate
  end end }
end }
yield = function(candidate) emitted[#emitted + 1] = candidate end
env.pattern, env.pattern2 = "main", "pair"
rime_api.regex_match = function(input, pattern)
  return pattern == "main" and #input == 3 or pattern == "pair" and #input >= 4
end
table_like.t12.func("bpi", { start = 0, _end = 3 }, env)
assert(#emitted == 1 and emitted[1].preedit == "bpI", "普通单字的调辅在音节后大写")
text, emitted = "甲乙", {}
table_like.t12.func("btxkiu", { start = 0, _end = 6 }, env)
assert(#emitted == 1 and emitted[1].preedit == "btI xku", "标准二字词的两个调辅按 1/2 位大小写")
text, emitted = "甲乙丙", {}
rime_api.regex_match = function() return true end
table_like.jianpin.func("erfaiu", { start = 0, _end = 6 }, env)
assert(#emitted == 1 and emitted[1].preedit == "ei rA fU", "三字词调辅按实际 213 字位和 1/2/3 位大小写显示")
print("table_like auxiliary display: native single, pair and three-word tone paths passed")
