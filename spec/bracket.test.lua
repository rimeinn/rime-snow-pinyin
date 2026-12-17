package.path = "./lua/?.lua;" .. package.path
local snow = require "snow.snow"
local bracket = require "snow.bracket"
local query = require "snow.bracket_query"
local function key(code)
  return { keycode = type(code) == "string" and code:byte() or code,
    release = function() return false end, ctrl = function() return false end,
    alt = function() return false end, super = function() return false end, caps = function() return false end }
end
local segment = { start = 0, _end = 1, selected_index = 0, has_tag = function(_, tag) return tag == "abc" end }
local properties, options, commits, forwarded = {}, {}, {}, {}
local context = { input = "b", caret_pos = 1 }
function context:get_property(k) return properties[k] or "" end
function context:set_property(k, v) properties[k] = v end
function context:get_option(k) return options[k] or false end
function context:refresh_non_confirmed_composition() self.refreshes = (self.refreshes or 0) + 1 end
function context:push_input(s) self.input = self.input .. s; self.caret_pos = #self.input; segment._end = #self.input end
function context:pop_input(n) self.input = self.input:sub(1, #self.input - n); self.caret_pos = #self.input; segment._end = #self.input end
function context:clear() self.input = ""; self.caret_pos = 0; segment._end = 0 end
function context:get_selected_candidate() return self.selected end
context.composition = { toSegmentation = function() return { back = function() return segment end } end }
context.update_notifier = { connect = function() return { disconnect = function() end } end }
Candidate = function(kind, first, last, text, comment)
  return { type = kind, _start = first, _end = last, text = text, comment = comment,
    get_genuine = function(self) return self end }
end
Memory = function() error("静态连接不能访问用户词典") end
DictEntry = function() error("静态连接不能创建学习条目") end
local env = { engine = { context = context, schema = { schema_id = "snow_landao", config = {
  get_string = function(_, k) if k == "word_length/layout" then return "21x21" end end,
} }, commit_text = function(_, text) commits[#commits + 1] = text end,
  process_key = function(_, event) forwarded[#forwarded + 1] = event.keycode end } }
bracket.processor.init(env)
local q = env.bracket_query
q.bracket_routes = "\nbhvu\tbu4\t不\nbhuu\tbu4\t布\nbkii\tbi4\t必\n"
q.bracket_words = { ["bu4 shi4"] = { ["不是"] = 100, ["布是"] = 1 }, ["bi4 shi4"] = { ["必是"] = 10 },
  ["bu4 shang4"] = { ["不上"] = 1e9 } }
local fenv = { engine = env.engine }
bracket.filter.init(fenv)
local emitted = {}
yield = function(candidate) emitted[#emitted + 1] = candidate end
local empty = { iter = function() return function() return nil end end }
local function menu()
  emitted = {}; bracket.filter.func(empty, fenv)
  context.selected = emitted[1]
  return emitted
end
local function input(code)
  context.input, context.caret_pos, segment._end = code, #code, #code
end
assert(bracket.processor.func(key("["), env) == snow.kAccepted and #commits == 0)
assert(menu()[1].text == "不是" and #emitted == 3, "是桶非空时，上桶不参与，所有候选可选")
local function navigation_keeps_binding()
  local original_input, original_shape = context.input, context:get_property("shape_input")
  local original_refreshes, original_selection = context.refreshes, segment.selected_index
  local original_base = context:get_property("snow_bracket_base")
  local original_binding = context:get_property("snow_bracket")
  for _, modifier in ipairs({ "ctrl", "alt", "super" }) do
    for _, code in ipairs({ "j", "k", "h", "l", "m", ",", 0xffe3, 0xffe9, 0xffeb }) do
      local event = key(code)
      event[modifier] = function() return true end
      assert(bracket.processor.func(event, env) == snow.kNoop)
      assert(context:get_property("snow_bracket") == original_binding and context:get_property("snow_bracket_base") == original_base,
        "组合键不能清除连接或其撤销基码")
      assert(context.input == original_input and context:get_property("shape_input") == original_shape
        and context.refreshes == original_refreshes and segment.selected_index == original_selection,
        "组合键不能编辑输入、刷新菜单或重置选中项")
    end
  end
  for _, code in ipairs({ 0xff52, 0xff54, 0xff55, 0xff56 }) do
    assert(bracket.processor.func(key(code), env) == snow.kNoop)
    assert(context:get_property("snow_bracket") == original_binding and context.refreshes == original_refreshes,
      "原生上下及翻页键保留连接菜单")
  end
end
navigation_keeps_binding()
local hint = require "snow.hint"
local original = emitted
emitted = {}
local cursor = 0
hint.func({ iter = function() return function()
  cursor = cursor + 1; return original[cursor]
end end }, { engine = env.engine })
assert(#emitted == 3 and emitted[2].text == original[2].text,
  "630 单键提示不能插入连接候选，使按 2 选中提示字")
bracket.processor.func(key(snow.kBackSpace), env)
input("bh"); bracket.processor.func(key("["), env)
bracket.processor.func(key("v"), env)
assert(properties.shape_input == "v" and context.input == "bh", "21×21 补辅不能塞进主音码")
navigation_keeps_binding()
assert(menu()[1].text == "不是" and #emitted == 1, "补辅按实际字形过滤，不能混用同音字的形码")
assert(emitted[1].preedit == "bhV·[", "单字连接的形辅同样大写第一辅")
bracket.processor.func(key(snow.kBackSpace), env)
assert(properties.shape_input == "" and properties.snow_bracket == "1")
bracket.processor.func(key(snow.kBackSpace), env)
assert(properties.snow_bracket == "" and context.input == "bh", "撤销不学习、不提交")
input("b")
bracket.processor.func(key("["), env); menu()
context.selected = emitted[2]
local chosen = context.selected.text
bracket.processor.func(key("b"), env)
assert(commits[1] == chosen and forwarded[1] == string.byte("b"))
assert(properties.snow_bracket_learned == nil, "静态连接不能写入学习状态")
assert(not snow.redispatching and snow.handover == nil)
input("b"); bracket.processor.func(key("["), env)
assert(menu()[1].text == "不是", "选过其他候选也不能改变静态连接首选")
bracket.processor.func(key(snow.kEscape), env)
assert(context.input == "")
input("bh"); bracket.processor.func(key("["), env)
menu(); bracket.processor.func(key(snow.kSpace), env)
assert(#commits == 2)
input("b"); options.buffered = true
assert(bracket.processor.func(key("["), env) == snow.kNoop, "缓冲模式保持原有接口")
options.buffered = false
-- 无是词时进入上桶，桶间不能按总频率竞争。
q.bracket_words = { ["bu4 shang4"] = { ["不上"] = 1 } }; q.bracket_result_input = nil
bracket.processor.func(key("["), env)
assert(menu()[1].text == "不上")
bracket.processor.func(key(snow.kEscape), env)
-- 三拼前两码补调进入原始音码；之后笔画进入 shape_input。
env.engine.schema.schema_id = "snow_lanpin"
input("bh"); q.bracket_routes = "\nbhavi\tbu4\t不\n"; q.bracket_route_input = nil
bracket.processor.func(key("["), env)
bracket.processor.func(key("a"), env)
assert(context.input == "bha" and properties.shape_input == "")
bracket.processor.func(key("v"), env)
assert(context.input == "bha" and properties.shape_input == "v")
assert(menu()[1].preedit == "bhAv·[", "单字连接的调码与笔画按完整辅码序列连续计数")
bracket.processor.func(key(snow.kBackSpace), env)
bracket.processor.func(key(snow.kBackSpace), env)
assert(context.input == "bh" and properties.snow_bracket == "1")
bracket.processor.fini(env)
print("bracket: 静态桶间回退、读音／形码隔离、补辅撤销、顶屏确认及不访问学习接口通过")

-- 简词预览和 630 说明只格式化声母之后的辅码，不把声母计为第一辅。
local saved_rime_api = rime_api
rime_api = rime_api or {}
local regex_match = rime_api.regex_match
rime_api.regex_match = function(_, pattern) return pattern == "short" end
properties.snow_bracket, properties.shape_input = "", "u"
input("b")
local henv = { engine = env.engine, shortcut_pattern = "short", phrase_pattern = "phrase",
  shortcut_keys = "o", fixed = { buo = "不要" }, reverse_630 = { ["不要"] = "buo" } }
local function hints()
  local done = false
  emitted = {}
  hint.func({ iter = function() return function()
    if done then return nil end
    done = true
    return Candidate("phrase", 0, #context.input, "不要", "")
  end end }, henv)
end
hints()
assert(#emitted == 2 and emitted[2].comment == "bUo" and emitted[2].preedit == "bU")
properties.shape_input = ""
input("bdfg")
rime_api.regex_match = function(_, pattern) return pattern == "phrase" end
hints()
assert(#emitted == 1 and emitted[1].comment == "630: bUo")
rime_api.regex_match = regex_match
rime_api = saved_rime_api
print("hint auxiliary display: short-word previews and 630 hints preserve initial and auxiliary ordinals")
