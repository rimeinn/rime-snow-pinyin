-- 真实过滤器：简码字全路径让位；简词只在声声补辅桶让位，标准四码保留。
package.path = "./lua/?.lua;" .. package.path
package.loaded["snow.snow"] = {
  placeholder = "∅",
  current = function(context) return context.input end,
  get_dictionary_path = function() return "fixed" end,
  read_dictionary = function() return { b = { "不" }, bv = { "本" }, bva = { "不过" }, juo = { "讲" } } end,
}
local filter = require "snow.short_character"
local properties = {}
local context = { input = "", get_property = function(_, key) return properties[key] or "" end }
local env = { engine = { context = context } }
filter.init(env)
local function run(input, shape, status, texts, pinned)
  context.input = input
  properties.shape_input, properties.shape_status = shape, status
  local output = {}
  yield = function(candidate) output[#output + 1] = candidate.text end
  local i = 0
  filter.func({ iter = function() return function()
    i = i + 1
    if texts[i] then return { text = texts[i], type = "phrase", comment = pinned and "📌" or "" } end
  end end }, env)
  return table.concat(output, "|")
end
assert(run("b", "", "", {"不", "比"}) == "不|比")
assert(run("b", "v", "", {"本", "不", "比"}) == "本|不|比")
assert(run("bn", "", "", {"本", "奔", "不"}) == "奔|本|不")
assert(run("bn", "v", "", {"本", "奔"}) == "奔|本")
assert(run("b", "va", "", {"不过", "本"}) == "不过")
assert(run("b", "vi", "", {"不存在", "本"}) == "", "未分配的调辅槽保持空桶")
assert(run("b", "va", "", {"风平浪静"}, true) == "风平浪静", "手动固顶可覆盖默认二字词")
assert(run("b", "vi", "", {"风平浪静"}, true) == "风平浪静", "手动固顶可使用空槽")
assert(run("bg", "va", "initial_pair", {"不过", "变革"}) == "变革|不过")
assert(run("bg", "vau", "initial_pair", {"不过", "变革"}) == "变革|不过")
assert(run("bhgg", "", "", {"不过", "变革"}) == "不过|变革", "标准四码不能避让简词")
assert(run("bg", "v", "initial_pair", {"不过", "变革"}) == "不过|变革", "三码入口不额外后置")
env.short_codes["揉搓"] = "rov"
env.abb_codes.rov = true
assert(run("rc", "i", "initial_pair", {"揉搓", "入仓"}) == "入仓", "同码长迁移只回收旧三键入口")
assert(run("rc", "o", "initial_pair", {"揉搓"}) == "", "旧桶没有替代项也不重复占位")
assert(run("rov", "", "", {"揉搓"}) == "揉搓")
assert(run("rc", "", "initial_pair", {"揉搓"}) == "揉搓", "已有二键入口不回收")
assert(run("rc", "oo", "initial_pair", {"揉搓"}) == "揉搓", "更长空桶路径保留")
assert(run("rccq", "vi", "", {"揉搓"}) == "揉搓", "标准四码及补辅保留")
assert(run("bn", "", "", {"本"}) == "本", "只有简码字时仍可选择")
assert(filter.tags_match({ has_tag = function(_, tag) return tag == "abc" end }, env))
assert(not filter.tags_match({ has_tag = function() return false end }, env))
rime_api = { regex_match = function() return false end }
local postpone = require "snow.postpone"
context.input = "bg"
properties.shape_input, properties.shape_status = "va", "initial_pair"
local history_env = {
  engine = env.engine,
  known_candidates = { ["变革"] = 3 },
  disable = "",
  hard_short_codes = env.short_codes,
}
local reordered = {}
yield = function(candidate) reordered[#reordered + 1] = candidate.text end
postpone.finalize({ { text = "变革", type = "phrase" } }, { { text = "不过", type = "phrase" } },
  { { text = "∅" }, { text = "∅" } }, "bgva", history_env)
assert(table.concat(reordered, "|") == "变革|不过", "历史后置不能把已有简词重新推回首位")
assert(history_env.known_candidates["变革"] == 4, "记录实际展示首选")
print("short_character.test.lua: passed")

assert(run("bhgg", "va", "", {"不过", "变革"}) == "不过|变革", "标准四码补辅不因简词归属让位")
local repeated = {}; for i = 1, 101 do repeated[i] = "不过" end; repeated[102] = "变革"
assert(run("bg", "va", "initial_pair", repeated):sub(1, #"不过") == "不过", "21×21 同样有扫描上限，耗尽时保留原序")

-- 调笔单字固顶与同文字的原生 Phrase 隔离，不能把其学习身份带到其他音码桶。
local snow_mock = package.loaded["snow.snow"]
snow_mock.fixed_notfound_symbol = "📍"
snow_mock.fixed_symbol = "📌"
snow_mock.comment = function(candidate, comment) candidate.comment = comment end
Candidate = function(kind, start, finish, text, comment)
  return { type = kind, _start = start, _end = finish, text = text, comment = comment }
end
local fix = require "snow.fix"
local phrase = { type = "phrase", _start = 0, _end = 3, text = "讲", comment = "", learning_entry = "jiang3" }
context.input = "juo"
properties.shape_input = ""
context.composition = { toSegmentation = function() return { back = function() return { start = 0, _end = 3 } end } end }
assert(env.short_codes["讲"] == "juo" and env.abb_codes.juo == nil)
assert(run("juo", "", "", { "讲" }, true) == "讲")
assert(run("jju", "", "", { "讲", "奖" }) == "奖|讲")
context.input = "juo"
local fixed_env = { engine = { context = context, schema = { schema_id = "snow_lanpin" } }, dict = { juo = { "讲" } }, page_size = 6 }
local isolated = {}
yield = function(candidate) isolated[#isolated + 1] = candidate end
local emitted = false
fix.func({ iter = function() return function() if not emitted then emitted = true; return phrase end end end }, fixed_env)
assert(#isolated == 1 and isolated[1].text == "讲")
assert(isolated[1] ~= phrase and isolated[1].type == "fixed" and isolated[1].learning_entry == nil,
  "声调笔单字不得复用原生 Phrase 或携带其他桶的学习条目")
-- 同一文字在普通音码仍使用原生候选，隔离仅作用于声调笔入口。
context.input = "jju"
fixed_env.dict = { jju = { "讲" } }
isolated, emitted = {}, false
fix.func({ iter = function() return function() if not emitted then emitted = true; return phrase end end end }, fixed_env)
assert(isolated[1] == phrase and isolated[1].learning_entry == "jiang3")

-- 首选固顶已匹配且没有占位时，不为凑满一页预取后续昂贵候选。
local reads, first_yield_reads = 0, nil
context.input = "juo"
fixed_env.dict = { juo = { "精准" } }
local native_word = { type = "phrase", _start = 0, _end = 3, text = "精准", comment = "", learning_entry = "jing1 zhun3" }
yield = function(candidate)
  if not first_yield_reads then
    first_yield_reads = reads
    assert(candidate == native_word, "二字词必须保留原生学习身份")
  end
end
fix.func({ iter = function() return function()
  reads = reads + 1
  if reads == 1 then return native_word end
  if reads <= 6 then return { type = "phrase", _start = 0, _end = 3, text = "其他", comment = "" } end
end end }, fixed_env)
assert(first_yield_reads == 1, "首选已确定后应立即输出，不能预取一页")

-- 多字声辅辅有唯一短码归属，普通三声路径回收，标准长路径保留。
env.short_codes["称得上"] = "poa"
env.abb_codes.poa = true
env.shortcut_owners = { words = { ["称得上"] = "poa" }, codes = { poa = "称得上" }, costs = { ["称得上"] = 3 } }
assert(run("poa", "", "", {"称得上"}) == "称得上")
assert(run("pde", "", "", {"称得上", "其他"}) == "其他")
assert(run("pde", "u", "", {"称得上", "其他"}) == "称得上|其他")

-- 「的」「了」已有单键标点入口，运行时在二码及以内让位，三码起正常可用。
assert(run("dd", "", "", {"的", "德"}) == "德|的", "二码时「的」必须让位")
assert(run("lz", "", "", {"了", "嘞"}) == "嘞|了", "二码时「了」必须让位")
assert(run("dd", "o", "", {"的", "德"}) == "的|德", "三码起「的」不再让位")
assert(run("dd", "u", "", {"的", "德"}) == "的|德", "三码形辅起「的」不再让位")
assert(run("lz", "a", "", {"了", "嘞"}) == "了|嘞", "三码起「了」不再让位")
