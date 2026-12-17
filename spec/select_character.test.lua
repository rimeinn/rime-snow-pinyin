package.path = "./lua/?.lua;./lua/?/init.lua;" .. package.path

utf8 = {
  len = function(text)
    local count = 0
    for index = 1, #text do
      if text:byte(index) < 0x80 or text:byte(index) >= 0xc0 then count = count + 1 end
    end
    return count
  end,
  offset = function(text, target)
    local starts = {}
    for index = 1, #text do
      if text:byte(index) < 0x80 or text:byte(index) >= 0xc0 then table.insert(starts, index) end
    end
    local position = target > 0 and target or #starts + target + 1
    return starts[position]
  end,
}

local committed = ""
local adaptive_queries = 0
local adaptive_result = false
-- 本文件只测旧的以词定字回退；真实自适应查询另由 append_shi.test.lua 覆盖。
package.loaded["snow.append_shi"] = { commit = function()
  adaptive_queries = adaptive_queries + 1
  return adaptive_result
end }
package.loaded["snow.snow"] = {
  kAccepted = 1,
  kNoop = 2,
  commit_text = function(engine, text)
    engine:commit_text(text)
  end,
}

local processor = require "snow.select_character"

local function run(text, key)
  committed = ""
  local cleared = false
  local context = {
    has_menu = function() return true end,
    get_selected_candidate = function() return { text = text } end,
    clear = function() cleared = true end,
  }
  local engine = {
    context = context,
    commit_text = function(_, value) committed = committed .. value end,
  }
  local key_event = {
    modifier = 0,
    eq = function(_, expected) return expected == key end,
  }
  local result = processor.func(key_event, {
    engine = engine,
    first_key = "first",
    last_key = "last",
  })
  return result, committed, cleared
end

for _, example in ipairs({
  { text = "冰", key = "last", expected = "冰冰" },
  { text = "冰", key = "first", expected = "冰是" },
  { text = "𰻝", key = "first", expected = "𰻝是" },
  { text = "𰻝", key = "last", expected = "𰻝𰻝" },
  { text = "冰雪", key = "first", expected = "冰" },
  { text = "冰雪", key = "last", expected = "雪" },
  { text = "大家", key = "last", expected = "家" },
  { text = "𰻝冰雪", key = "first", expected = "𰻝" },
  { text = "冰雪𰻝", key = "last", expected = "𰻝" },
  { text = "嘚", key = "first", expected = "嘚是" },
}) do
  local before = adaptive_queries
  local result, actual, cleared = run(example.text, example.key)
  assert(result == 1, ("%s/%s should be accepted"):format(example.text, example.key))
  assert(actual == example.expected,
    ("%s/%s expected %s, got %s"):format(example.text, example.key, example.expected, actual))
  assert(cleared, ("%s/%s should clear context"):format(example.text, example.key))
  local expected_queries = example.key == "first" and utf8.len(example.text) == 1 and 1 or 0
  assert(adaptive_queries - before == expected_queries, "only a selected single character may query ×是")
end

adaptive_result = true
local before = adaptive_queries
local result = run("冰", "first")
assert(result == 1 and adaptive_queries == before + 1, "left key may accept adaptive ×是")
local repeated, actual, cleared = run("冰", "last")
assert(repeated == 1 and actual == "冰冰" and cleared, "right key must repeat even when ×是 is available")
assert(adaptive_queries == before + 1, "repeating must not query ×是")
local unrelated = run("冰", "other")
assert(unrelated == 2 and adaptive_queries == before + 1, "unrelated keys must pass through")
