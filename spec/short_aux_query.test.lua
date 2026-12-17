-- 三码短辅槽遇到短片段立即结束，不能扫描其后的整桶单字。
package.path = "./lua/?.lua;" .. package.path
package.loaded["snow.snow"] = { prepare = function(c) return c end }
package.loaded["snow.vacancy"] = { is_empty = function() return false end }
package.loaded["snow.candidate_priority"] = { promote_exact_user_phrase = function() end }
rime_api = { regex_match = function(_, pattern) return pattern == "t1" end }
local translator = require "snow.table_like".t12
local function run(input, enabled, popping, candidates)
  local examined, output = 0, {}
  yield = function(c) output[#output + 1] = c.text end
  local env = {
    short_aux_complete_only = enabled, pattern = "t1", pattern2 = "t2",
    engine = { context = {
      get_option = function() return popping end,
      composition = { toSegmentation = function() return { get_at = function() return nil end } end },
    } },
    translator = { query = function() return { iter = function() return function()
      examined = examined + 1
      local row = candidates[examined]
      if row == "must-stop" then error("短辅查询不应继续扫描单字尾部") end
      return row
    end end } end },
  }
  translator.func(input, {start=0,_end=#input}, env)
  return table.concat(output, "|"), examined
end
local full = {text="精准",_start=0,_end=3,quality=0}
local partial = {text="精",_start=0,_end=1,quality=0}
for _, input in ipairs({"juo","doa","boa"}) do
  local result, count = run(input,true,true,{full,partial,"must-stop"})
  assert(result == "精准" and count == 2)
end
assert(run("juo",true,true,{partial,"must-stop"}) == "")
assert(run("juo",true,false,{full,partial}) == "精准|精", "整句模式保持原行为")
assert(run("jju",true,true,{full,partial}) == "精准|精", "标准音码不受影响")
assert(run("juo",false,true,{full,partial}) == "精准|精", "其他方案不受影响")
print("short auxiliary query: 7 cases passed")

-- 道系把辅键存入 shape_input；保留固定器的前 100 项匹配范围，不扫描整个声母桶。
local main = require "snow.table_like".main
for _, id in ipairs({ "snow_landao", "snow_liandao", "snow_jiandao", "snow_lanpin", "snow_hedao" }) do
  local queries, examined, output, shape, popping = 0, 0, {}, "uo", true
  Component = { Translator = function()
    return { query = function()
      queries = queries + 1
      return { iter = function()
        local count = 0
        return function()
          count = count + 1
          if count > 110 then return nil end
          examined = examined + 1
          return { text = "精", _start = 0, _end = 1, quality = 0 }
        end
      end }
    end }
  end }
  local env = { engine = { schema = { schema_id = id }, context = {
    get_option = function() return popping end,
    get_property = function(_, name) return name == "shape_input" and shape or "" end,
  } } }
  main.init(env)
  yield = function(c) output[#output + 1] = c.text end
  main.func("j", { start = 0, _end = 1 }, env)
  local shape_shortcut = id == "snow_landao" or id == "snow_liandao" or id == "snow_jiandao"
  assert(queries == 1)
  assert(examined == (shape_shortcut and 100 or 110), id .. " 完整声辅辅不能穷举声母桶")
  if shape_shortcut then
    assert(#output == 100)
    -- 回删到声辅、声母，或处于标准音码、声声补辅、整句，均保留原生查询。
    for _, suffix in ipairs({ "", "u", "uoa", "u1" }) do
      shape = suffix
      main.func("j", { start = 0, _end = 1 }, env)
    end
    shape = "uo"
    main.func("jj", { start = 0, _end = 2 }, env)
    popping = false
    main.func("j", { start = 0, _end = 1 }, env)
    assert(queries == 7 and #output == 760, id .. " 其他路径不得截断")
  end
end
print("shape short auxiliary query: three layouts cap the bucket, other paths preserved")
