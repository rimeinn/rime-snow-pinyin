package.path = "./lua/?.lua;" .. package.path
local snow = require "snow.snow"
local connector = require "snow.connector"
local preferences = {}
_G.rime_api = { get_user_data_dir = function() return "." end }
_G.Config = function()
  local values = {}
  return {
    load_from_file = function() for k,v in pairs(preferences) do values[k]=v end;return true end,
    get_bool = function(_, k) return values[k] end,
    set_bool = function(_, k, v) values[k]=v end,
    save_to_file = function() preferences=values;return true end,
  }
end
local callbacks = {}
local function notifier()
  return { connect = function(_, fn)
    callbacks[#callbacks + 1] = fn
    return { disconnect = function() end }
  end }
end
local segment = { start = 0, _end = 1, selected_index = 0, has_tag = function(_, tag) return tag == "abc" end }
local ctx = { input = "x", caret_pos = 1, properties = {}, options = { connector_mode = true },
  option_update_notifier = notifier(), update_notifier = notifier() }
ctx.composition = { toSegmentation = function() return { back = function() return segment end } end }
function ctx:get_property(k) return self.properties[k] or "" end
function ctx:set_property(k, v) self.properties[k] = v end
function ctx:get_option(k) return self.options[k] or false end
function ctx:set_option(k, v) self.options[k] = v end
function ctx:refresh_non_confirmed_composition() self.refreshes = (self.refreshes or 0) + 1 end
function ctx:push_input(s) self.input = self.input .. s; self.caret_pos = #self.input; segment._end = #self.input end
function ctx:pop_input(n) self.input = self.input:sub(1, #self.input - n); self.caret_pos = #self.input; segment._end = #self.input end
function ctx:clear() self.input = ""; self.caret_pos = 0; segment._end = 0 end
function ctx:get_selected_candidate() return self.selection end
local output, forwarded = {}, {}
local env = { engine = { schema = { schema_id = "snow_hedao" }, context = ctx,
  commit_text = function(_, s) output[#output + 1] = s end,
  process_key = function(_, key) forwarded[#forwarded + 1] = key.keycode end } }
local function key(code)
  return { keycode = type(code) == "string" and string.byte(code) or code,
    release = function() return false end, ctrl = function() return false end,
    alt = function() return false end, super = function() return false end, caps = function() return false end }
end
connector.processor.init(env)
assert(ctx.options.connector_mode == true, "new schema defaults to connectors")
ctx.input = "s";ctx.caret_pos = 1;segment._end = 1
assert(connector.processor.func(key("]"), env) == snow.kNoop, "right bracket must reach single-character repetition")
assert(connector.processor.func(key("["), env) == snow.kAccepted)
assert(ctx:get_property("snow_connector") == "[" and #output == 0)
local function navigation_keeps_binding()
  local original_input, original_shape = ctx.input, ctx:get_property("shape_input")
  local original_refreshes, original_selection = ctx.refreshes, segment.selected_index
  local original_base = ctx:get_property("snow_connector_base")
  local original_binding = ctx:get_property("snow_connector")
  for _, modifier in ipairs({ "ctrl", "alt", "super" }) do
    for _, code in ipairs({ "j", "k", "h", "l", "m", ",", 0xffe3, 0xffe9, 0xffeb }) do
      local event = key(code)
      event[modifier] = function() return true end
      assert(connector.processor.func(event, env) == snow.kNoop)
      assert(ctx:get_property("snow_connector") == original_binding and ctx:get_property("snow_connector_base") == original_base,
        "组合键不能清除连接或其撤销基码")
      assert(ctx.input == original_input and ctx:get_property("shape_input") == original_shape
        and ctx.refreshes == original_refreshes and segment.selected_index == original_selection,
        "组合键不能编辑输入、刷新菜单或重置选中项")
    end
  end
  for _, code in ipairs({ 0xff52, 0xff54, 0xff55, 0xff56 }) do
    assert(connector.processor.func(key(code), env) == snow.kNoop)
    assert(ctx:get_property("snow_connector") == original_binding and ctx.refreshes == original_refreshes,
      "原生上下及翻页键保留连接菜单")
  end
end
navigation_keeps_binding()
connector.processor.func(key("a"), env)
assert(ctx.input == "sa" and ctx:get_property("snow_connector") == "[")
connector.processor.func(key(snow.kBackSpace), env)
assert(ctx.input == "s" and ctx:get_property("snow_connector") == "[")
connector.processor.func(key(snow.kBackSpace), env)
assert(ctx.input == "s" and ctx:get_property("snow_connector") == "")
ctx.input = "khwi";ctx.caret_pos = 4;segment._end = 4
assert(connector.processor.func(key("["), env) == snow.kNoop, "multi-character cores retain old select-character handling")
ctx.input = "x";ctx.caret_pos = 1;segment._end = 1
ctx.options.connector_mode = true
assert(connector.processor.func(key("J"), env) == snow.kAccepted)
assert(ctx.input == "x" and ctx:get_property("snow_connector") == "j" and #output == 0)
navigation_keeps_binding()
connector.processor.func(key("a"), env)
assert(ctx.input == "xa" and #output == 0)
navigation_keeps_binding()
connector.processor.func(key(snow.kBackSpace), env)
assert(ctx.input == "x" and ctx:get_property("snow_connector") == "j" and #output == 0)
connector.processor.func(key(snow.kBackSpace), env)
assert(ctx.input == "x" and ctx:get_property("snow_connector") == "" and #output == 0)
connector.processor.func(key("J"), env)
ctx.selection = { text = "连接结果", get_genuine = function() return { type = "connector_match" } end }
connector.processor.func(key("b"), env)
assert(#output == 1 and output[1] == "连接结果" and #forwarded == 1 and forwarded[1] == string.byte("b"))
assert(not snow.redispatching and snow.handover == nil)
ctx.input = "xas";ctx.caret_pos = 3;segment._end = 3
connector.processor.func(key("J"), env)
connector.processor.func(key("a"), env)
assert(ctx.input == "xasa", "SBS auxiliary refinement stays pending")
ctx.selection = nil
connector.processor.func(key("b"), env)
assert(#output == 1 and #forwarded == 1, "empty result must not commit stale text")
connector.processor.func(key(snow.kEscape), env)
assert(ctx.input == "" and ctx:get_property("snow_connector") == "")
ctx.input = "xxxx";ctx.caret_pos = 4;segment._end = 4
assert(connector.processor.func(key("J"), env) == snow.kNoop)
assert(ctx:get_property("snow_connector") == "", "four-main long-word continuation preserved")
for _, input in ipairs({ "xxxa", "xxxaa", "xxxaaa", "xasa", "xasaa", "xasaaa", "xasx", "xasxa", "xasxaa", "xxxxa", "xxxxaa" }) do
  ctx.input = input;ctx.caret_pos = #input;segment._end = #input
  assert(connector.processor.func(key("J"), env) == snow.kAccepted, input)
  assert(ctx:get_property("snow_connector") == "j", input)
  connector.processor.func(key(snow.kBackSpace), env)
  assert(ctx.input == input and ctx:get_property("snow_connector") == "", input)
end
assert(not connector.legal("xnaaaaa"))
assert(connector.legal("xnaaaaa", true))
assert(not connector.legal("xxxaaaa", true))
assert(not connector.legal("xxxxJ", true))
for letter in ("bpmfdtnlgkhjqwvxrzcsy"):gmatch(".") do
  ctx.input = "khwi";ctx.caret_pos = 4;segment._end = 4
  connector.processor.func(key("J"), env)
  connector.processor.func(key("e"), env)
  connector.processor.func(key("a"), env)
  connector.processor.func(key(snow.kBackSpace), env)
  assert(ctx.input == "khwie" and ctx:get_property("snow_connector") == "j")
  ctx.selection = { text = "就可以", get_genuine = function() return { type = "connector_match" } end }
  local n = #output
  connector.processor.func(key(letter), env)
  assert(#output == n + 1 and output[#output] == "就可以" and forwarded[#forwarded] == letter:byte())
end
ctx.input = "khwi";ctx.caret_pos = 4;segment._end = 4
connector.processor.func(key("J"), env)
connector.processor.func(key("e"), env)
connector.processor.func(key("K"), env)
connector.processor.func(key("a"), env)
connector.processor.func(key(snow.kBackSpace), env)
assert(ctx.input == "khwie" and ctx:get_property("snow_connector") == "k")
connector.processor.func(key(snow.kBackSpace), env)
assert(ctx.input == "khwie" and ctx:get_property("snow_connector") == "", "replacement binds at the current core")
connector.processor.fini(env)
-- Both true and false persist, independently of other schemas and raw composition.
ctx.options.connector_mode = true
callbacks[1](ctx, "connector_mode")
ctx.options.connector_mode = false
connector.processor.init(env)
assert(ctx.options.connector_mode == true)
ctx.options.connector_mode = false
callbacks[3](ctx, "connector_mode")
connector.processor.fini(env)
ctx.options.connector_mode = true
connector.processor.init(env)
assert(ctx.options.connector_mode == false)
assert(preferences["schemas/snow_hedao/enabled"] == false)
connector.processor.fini(env)
env.engine.schema.schema_id = "snow_hepin"
ctx.options.connector_mode = true
connector.processor.init(env)
assert(ctx.options.connector_mode == true, "unset schema defaults to connectors independently of another schema")
ctx.options.connector_mode = true
callbacks[7](ctx, "connector_mode")
connector.processor.fini(env)
env.engine.schema.schema_id = "snow_hedao"
connector.processor.init(env)
assert(ctx.options.connector_mode == false and preferences["schemas/snow_hepin/enabled"] == true)
connector.processor.fini(env)

-- Filter uses the generated real index; no Rime deployment is invoked.
_G.rime_api = { get_user_data_dir = function() return "." end }
_G.Candidate = function(t, start, ending, text, comment)
  return { type = t, start = start, _end = ending, text = text, comment = comment }
end
local candidates = {}
_G.yield = function(c) candidates[#candidates + 1] = c end
local fenv = { engine = env.engine }
connector.filter.init(fenv)
ctx.input = "s";ctx.caret_pos = 1;segment._end = 1;ctx:set_property("snow_connector", "[")
local no_candidates = { iter = function() return function() return nil end end }
connector.filter.func(no_candidates, fenv)
assert(candidates[1].text == "三是" and candidates[1].comment:find("__是", 1, true) == 1)
for _, c in ipairs(candidates) do assert(utf8.len(c.text) == 2 and c.text:sub(-3) == "是") end
assert(candidates[1].preedit == "s·[")
ctx.input = "ba";ctx.caret_pos = 2;segment._end = 2;candidates = {}
connector.filter.func(no_candidates, fenv)
assert(#candidates > 0 and candidates[1].text:sub(-3) == "上", "empty shi bucket falls back to shang")
-- A missing index must never append to a multi-character native candidate for [.
fenv.connector_index = "";candidates = {}
local n = 0
connector.filter.func({ iter = function() return function()
  n = n + 1
  if n == 1 then return { text = "多字", _end = 2 } end
  if n == 2 then return { text = "八", _end = 2 } end
end end }, fenv)
assert(#candidates == 1 and candidates[1].text == "八是")
candidates = {}
ctx.input = "x";ctx.caret_pos = 1;segment._end = 1;ctx:set_property("snow_connector", "y")
local empty = { iter = function() return function() return nil end end }
connector.filter.func(empty, fenv)
assert(#candidates > 0 and candidates[1].type == "connector_match")
assert(candidates[1].text == "除外" and candidates[1].comment:find("__外", 1, true) == 1)
assert(candidates[1].comment:find("续 U", 1, true), "独立续码提示的首键突出显示")
ctx.input = "b";candidates = {}
connector.filter.func(empty, fenv)
assert(candidates[1].text == "并未" and candidates[2].text == "必先", "mixed bucket preserves generated frequency order")
ctx.input = "hxvie";ctx:set_property("snow_connector_base", "hxvi");ctx:set_property("snow_connector", "w");candidates = {}
connector.filter.func(empty, fenv)
assert(candidates[1].text == "还是有" and candidates[1].preedit == "hxviW 续 E")
assert(candidates[1].comment:find("续 O", 1, true))
for _, case in ipairs({
  { "hxvieo", "hxvieo", "w", "hxviEoW" }, -- 标准二字词声韵码不计入辅序。
  { "hxvieo", "hxvie", "w", "hxviEW 续 O" },
  { "besuau", "besuau", "w", "bEsuAuW" }, -- 三字声辅声的第二键是第一辅。
  { "besuau", "besua", "w", "bEsuAW 续 U" },
  { "vydlae", "vydlae", "h", "vydlAeH" },
}) do
  ctx.input = case[1];ctx:set_property("snow_connector_base", case[2]);ctx:set_property("snow_connector", case[3]);candidates = {}
  connector.filter.func(empty, fenv)
  assert(candidates[1] and candidates[1].preedit == case[4], case[1])
end
-- 三字 AAAU 的第四键是韵码，AAA+B 的第四键是辅码；复用实际空桶判定。
local vacancy = require "snow.vacancy"
local original_is_empty = vacancy.is_empty
fenv.vacancy_translator = {};fenv.vacancy_memory = {};fenv.vacancy_projection = {}
fenv.connector_key = "w"
fenv.connector_index = "\nxvfao\t2\t测试词有\t1\tpost\tu\n"
for _, vacant in ipairs({ false, true }) do
  vacancy.is_empty = function(input) assert(input == "fa");return vacant end
  ctx.input = "xvfao";ctx:set_property("snow_connector_base", "xvfa");ctx:set_property("snow_connector", "w");candidates = {}
  connector.filter.func(empty, fenv)
  assert(candidates[1].preedit == (vacant and "xvfAW 续 O" or "xvfaW 续 O"))
  assert(candidates[1].comment:find(vacant and "续 U" or "续 U", 1, true))
end
vacancy.is_empty = original_is_empty
fenv.connector_key = "["
fenv.connector_index = "\nbuua\t0\t不是\t1\tpost\tu\n"
ctx.input = "buua";ctx:set_property("snow_connector_base", "b");ctx:set_property("snow_connector", "[");candidates = {}
connector.filter.func(empty, fenv)
assert(candidates[1].preedit == "b·[ 续 UuA", "续码提示按自身显示字母序号奇大偶小")
assert(candidates[1].comment:find("续 U", 1, true))
ctx.input = "x";ctx:set_property("snow_connector_base", "x")
local old_index = fenv.connector_index
candidates = {};ctx:set_property("snow_connector", "r")
local yielded = false
connector.filter.func({ iter = function() return function()
  if yielded then return nil end;yielded = true;return { text = "核心", _end = 1, comment = "形 E", preedit = "x 形 A" }
end end }, fenv)
assert(candidates[1].text == "核心让" and candidates[1].type == "connector_fallback")
assert(candidates[1].comment == "__让 形 E", "fallback preserves native auxiliary hints")
assert(candidates[1].preedit == "xR (x 形 A)")
assert(fenv.connector_index ~= old_index and fenv.connector_key == "r", "one key index cached")
connector.filter.fini(fenv)
-- All three 21x26 schemas share roles, but load their own legal codes and index.
for _, id in ipairs({ "snow_hepin", "snow_huandao" }) do
  local fenv = { engine = env.engine }
  env.engine.schema.schema_id = id
  connector.processor.init(env)
  ctx.options.connector_mode = true
  ctx.input = "b";ctx.caret_pos = 1;segment._end = 1
  local commits = #output
  assert(connector.processor.func(key("["), env) == snow.kAccepted)
  assert(ctx:get_property("snow_connector") == "[" and #output == commits)
  connector.filter.init(fenv);candidates = {}
  connector.filter.func(empty, fenv)
  assert(candidates[1].text == "不是" and candidates[1].comment:find("__是", 1, true) == 1)
  if id == "snow_hepin" then
    connector.processor.func(key("u"), env)
    assert(ctx.input == "bu" and #output == commits)
    connector.processor.func(key(snow.kBackSpace), env)
    assert(ctx.input == "b" and ctx:get_property("snow_connector") == "[")
  end
  connector.processor.func(key(snow.kBackSpace), env)
  assert(ctx:get_property("snow_connector") == "" and ctx.input == "b")
  connector.processor.fini(env);connector.filter.fini(fenv)
end
print("connector: preview, refinement, undo, commit, empty state, grammar and generated-index checks passed")
