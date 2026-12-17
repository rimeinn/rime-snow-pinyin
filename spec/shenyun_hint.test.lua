package.path = "./lua/?.lua;" .. package.path

local auxiliary_hint = require "snow.auxiliary_hint"

assert(auxiliary_hint.label("形", "uo") == "形 Uo")
assert(auxiliary_hint.label("形", "uo/ia") == "形 Uo/Ia")
assert(auxiliary_hint.label("形", "o") == "形 O")
assert(auxiliary_hint.label("声声形", "uo") == "声声形 Uo")
assert(auxiliary_hint.label("形", "uo", { 1, 3 }) == "形 U₁o₃")
assert(auxiliary_hint.label("形", "uo/ia", { 1, 3 }) == "形 U₁o₃/I₁a₃")
assert(auxiliary_hint.label("形", "o", { 1, 3 }, 1) == "形 O₃")
assert(auxiliary_hint.label("形", "uo", { 1 }) == "形 Uo")
assert(auxiliary_hint.label("形", "uo", { 10, 11 }) == "形 U₁₀o₁₁")
assert(auxiliary_hint.label("声声", "") == "声声")
assert(auxiliary_hint.format_codes("uova") == "UoVa")
assert(auxiliary_hint.format_codes("UOVA") == "UoVa")
assert(auxiliary_hint.format_codes("ova", nil, 1) == "oVa")
assert(auxiliary_hint.format_codes("ova", { 2, 2, 1, 1 }, 1, 0) == "O₂v₁A₁")
assert(auxiliary_hint.format_codes("uova/iaui") == "UoVa/IaUi")
assert(auxiliary_hint.format_codes("uo~") == "Uo~")
assert(auxiliary_hint.label("形", "ova", { 2, 2, 1, 1 }, 1) == "形 O₂v₁A₁")
-- 剩余提示独立从大写开始；只有字位跳过已消耗的码，UTF-8 下标不占字母序号。
for offset = 0, 7 do
  local positions = { 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 }
  local actual = auxiliary_hint.label("形", "uova/iaui", positions, offset)
  local subscript = tostring(offset + 1):gsub("%d", { ["1"] = "₁", ["2"] = "₂", ["3"] = "₃", ["4"] = "₄", ["5"] = "₅", ["6"] = "₆", ["7"] = "₇", ["8"] = "₈" })
  assert(actual:find("形 U" .. subscript, 1, true) == 1)
  assert(actual:find("/I" .. subscript, 1, true))
end

assert(auxiliary_hint.next_codes({ "ui", "uo" }, "") == "ui/uo")
assert(auxiliary_hint.next_codes({ "ui", "uo" }, "u") == "i/o")

assert(auxiliary_hint.format_preedit("dk jw", "ui", "shape", { 1, 2 }) == "dk jw 形 Ui")
assert(auxiliary_hint.format_preedit("dk jw", "ui", "tone", { 1, 2 }) == "dkU jwi")

assert(auxiliary_hint.format_preedit("d k jw", "ui", "tone", { 2, 1 }) == "di kU jw")

assert(auxiliary_hint.format_preedit("dk", "uia", "tone", { 1 }) == "dkU 笔 Ia")

print("shenyun_hint.test.lua: ok")

local current = "q"
package.loaded["snow.snow"] = {
  current = function() return current end,
  get_dictionary_path = function() return "fixture" end,
  read_dictionary = function() return { q = { "三", "3" }, s = { "这" } } end,
}
package.loaded["snow.shenyun_hints"] = {
  fixture = { q = { { text = "提示", code = "qz" } }, s = { { text = "支持", code = "sx" } } },
}
Candidate = function(kind, start, finish, text, comment)
  return { type = kind, _start = start, _end = finish, text = text, comment = comment }
end
local filter = require "snow.shenyun_hint"
local env = { engine = { schema = { schema_id = "fixture", config = { get_string = function() return "qs" end } }, context = {} } }
filter.init(env)
local function collect(texts)
  local result = {}
  local translation = { iter = function()
    local index = 0
    return function()
      index = index + 1
      local text = texts[index]
      if text then return Candidate("phrase", 0, 1, text, "") end
    end
  end }
  yield = function(candidate)
    if candidate.type == "hint" then
      assert(candidate.comment == (current == "q" and "声声 Qz" or "声声 Sx"))
      assert(candidate.preedit == current)
    end
    result[#result + 1] = candidate.text
  end
  filter.func(translation, env)
  return table.concat(result, " ")
end
assert(collect({ "三", "3", "其" }) == "三 3 提示 其", "数字固顶必须排在空桶提示之前")
current = "s"
assert(collect({ "这", "中", "着" }) == "这 支持 中 着", "其他单键的提示位置及自然候选顺序不变")
assert(collect({}) == "", "空翻译不生成提示")
print("shenyun fixed-prefix hints: ok")

local active_connector = ""
env.engine.context.get_property = function(_, key)
  return key == "snow_connector" and active_connector or ""
end
local segment = { has_tag = function(_, tag) return tag == "abc" end }
assert(filter.tags_match(segment, env))
for _, key in ipairs({ "j", "r", "]" }) do
  active_connector = key
  assert(not filter.tags_match(segment, env), "connector candidates must not contain ordinary empty-bucket hints")
end
active_connector = ""
assert(filter.tags_match(segment, env), "undo restores ordinary initial hints")
