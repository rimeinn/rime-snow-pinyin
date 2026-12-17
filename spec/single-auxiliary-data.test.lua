-- 纯 Lua 排序契约，不启动 Rime 或桌面输入法。
package.path = "./lua/?.lua;" .. package.path
-- 本机 Lua 5.1 的测试替身：测试部件都是 ASCII，只需统计汉字码点数。
if not utf8 then
  utf8 = {
    len = function(text) local _, count = text:gsub("[^\128-\191]", ""); return count end,
    char = string.char,
    codes = function(text)
      assert(not text:find("[\128-\255]"), "测试部件必须为 ASCII")
      local index = 0
      return function() index = index + 1; if index <= #text then return index, text:byte(index) end end
    end,
  }
end
package.loaded["snow.snow"] = { current = function(context) return context.input end }
package.loaded["snow.bihua"] = { codes = function(text) return text == "士" and { "121" } or { "1213" }, true end }
local filter = require "snow.single_auxiliary_priority"
local env = { layout = "21x21", shape_mode = true, schema_id = "snow_landao",
  elements = { lookup = function(_, text) return text == "空" and "" or text == "整" and "abcd" or "abcdx" end },
  mapping = { a = "o", b = "i", c = "a", d = "v", x = "u" } }
assert(filter.rank({text="整"}, "oiav", env) == 0)
assert(filter.rank({text="长"}, "oiav", env) == 0)
assert(filter.rank({text="空"}, "oiav", env) == 2)
local tone_env = {layout="21x21",shape_mode=false}
assert(filter.rank({text="士"}, "aviv", tone_env) == 0)
assert(filter.rank({text="誓"}, "aviv", tone_env) == 1)
local function run(input, candidates, shape_input, test_env)
  test_env = test_env or env
  test_env.engine = {context = {input=input,get_property=function(_, key) return key == "shape_input" and (shape_input or "") or "" end}}
  local rows = {}
  _G.yield = function(candidate) rows[#rows+1] = candidate.text end
  local translation = {iter=function() local i=0;return function() i=i+1;return candidates[i] end end}
  filter.func(translation, test_env)
  return table.concat(rows, ",")
end
assert(run("reoiav", {{text="空"},{text="长"},{text="整"}}) == "长,整,空")
assert(run("reoiav", {{text="空",type="user_phrase"},{text="长"},{text="整"}}) == "长,整,空")
assert(run("reoiav", {{text="整",comment="📌"},{text="空",type="user_phrase"},{text="长"}}) == "整,长,空")
assert(run("reoiav", {{text="空"},{text="整",comment="📌"},{text="长"}}) == "空,整,长")
assert(run("reoiav", {{text="空"},{text="词语"},{text="整"}}) == "空,词语,整")
assert(run("re", {{text="空"},{text="整"}}) == "空,整")
local radical_env = { layout = "", shape_mode = false, schema_id = "snow_sipin", elements = env.elements, mapping = env.mapping }
assert(run("wia", {{text="空"},{text="整"}}, "1m", radical_env) == "整,空")
assert(run("wia", {{text="空"},{text="整"}}, "1", radical_env) == "空,整")
assert(run("wia", {{text="空"},{text="整",type="user_phrase"}}, "1m", radical_env) == "整,空")
assert(run("wia", {{text="空",type="user_phrase"},{text="整"}}, "1m", radical_env) == "整,空")
assert(run("wia", {{text="空"},{text="整",comment="📌"}}, "1m", radical_env) == "空,整")
assert(run("wia", {{text="空"}}, "1m", radical_env) == "空")
-- 莲道末码的真实匹配可能刚好落在一百项未知部件候选之后。
local lookups = 0
local full_env = { layout = "21x21", shape_mode = true, schema_id = "snow_liandao",
  elements = { lookup = function(_, text)
    lookups = lookups + 1
    return text == "呣" and "abcd" or ""
  end }, mapping = env.mapping }
local function blocked_match(unknown_count)
  local candidates = {}
  for _ = 1, unknown_count do candidates[#candidates + 1] = { text = "空" } end
  candidates[#candidates + 1] = { text = "呣" }
  return candidates
end
local candidates = blocked_match(102)
local result = run("ms", candidates, "oaao", full_env)
assert(result:sub(1, #"呣") == "呣" and lookups == 103)
assert(select(2, result:gsub("空", "")) == 102) -- 未知部件候选全部保留。
lookups = 0
assert(run("ms", blocked_match(128), "oaao", full_env):sub(1, #"空") == "空")
assert(lookups == 128) -- 末码也不无限查找。
lookups = 0
assert(run("ms", candidates, "oaa", full_env):sub(1, #"空") == "空" and lookups == 100)
full_env.schema_id = "snow_landao"
lookups = 0
assert(run("ms", candidates, "oaao", full_env):sub(1, #"空") == "空" and lookups == 100)
full_env.schema_id = "snow_liandao"
for _, barrier in ipairs({ {text="整",comment="📌"}, {text="整",comment="📍"}, {text="词语"} }) do
  local guarded = blocked_match(101)
  table.insert(guarded, 101, barrier)
  lookups = 0
  assert(run("ms", guarded, "oaao", full_env):sub(1, #"空") == "空" and lookups == 100)
end
-- 无记录的学习字（user_phrase）不是屏障，真实匹配仍须越过它提前。
local unknown_user = blocked_match(101)
table.insert(unknown_user, 101, {text="空",type="user_phrase"})
lookups = 0
assert(run("ms", unknown_user, "oaao", full_env):sub(1, #"呣") == "呣" and lookups == 103)
print("single_auxiliary_priority: shape/stroke/radical ordering, fallback preservation and fixed/user barriers passed")
