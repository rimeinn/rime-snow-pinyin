-- 纯 Lua：核验新旧内核的代理码积分和反查平衡，不运行 Rime。
package.path = "./lua/?.lua;" .. package.path
local runtime = require "snow.runtime"
for _, version in ipairs({ "1.13.1", "1.14.0", "1.15.0" }) do
  assert(not runtime.has_quality_length(version), version)
end
for _, version in ipairs({ "1.16.0", "1.17.0", "1.17.0-git", "2.0.0", "" }) do
  assert(runtime.has_quality_length(version), version)
end
local snow = require "snow.snow"
local reverse = require "snow.pinyin_reverse"
local function check(modern)
  runtime.quality_length = modern
  local candidate = { _start = 2, _end = 7, quality = 3 }
  snow.prepare(candidate, "dl xm")
  assert(candidate._end == 6)
  assert(candidate.quality == (modern and 2.75 or 3))
  -- t12 的保留选项只能恢复实际扣过的积分；旧内核不能凭空加回。
  package.loaded["snow.vacancy"] = { is_empty = function() return false end }
  rime_api = { regex_match = function(_, pattern) return pattern == "only" end }
  local table_like = require "snow.table_like"
  local source = { _start = 0, _end = 5, quality = 3, type = "phrase", text = "读写" }
  source.get_genuine = function(self) return self end
  local table_env = {
    pattern = "only", pattern2 = "never", preserve_t12_proxy_quality = true,
    engine = { context = {
      get_option = function() return true end,
      composition = { toSegmentation = function() return { get_at = function() return nil end } end },
    } },
    translator = { query = function()
      local seen = false
      return { iter = function() return function()
        if not seen then seen = true; return source end
      end end }
    end },
  }
  yield = function(row) assert(row == source and row.quality == 3 and row._end == 4) end
  table_like.t12.func("dl xm", {start=0, _end=5}, table_env)
  local env = { engine = { schema = { config = { get_string = function() return "pinyin" end } } } }
  Component = { Translator = function(_, namespace, component)
    assert(namespace == "pinyin" and component == "script_translator")
    return { query = function()
      local seen = false
      return { iter = function() return function()
        if not seen then seen = true; return { quality = 0.125, text = "是" } end
      end end }
    end }
  end }
  reverse.init(env)
  local emitted = 0
  yield = function(row) emitted = emitted + 1; assert(row.quality == (modern and 0.125 or 1.125)) end
  reverse.func("shi", { has_tag = function(_, tag) return tag == "pinyin" end }, env)
  assert(emitted == 1)
  reverse.func("shi", { has_tag = function() return false end }, env)
  assert(emitted == 1)
  reverse.fini(env)
  assert(env.translator == nil)
end
check(false)
check(true)
print("runtime quality: version boundary, proxy positions/cost, reverse balancing and tag isolation passed")
