-- 纯 Lua：声辅单字可缩写声母，二字词必须保留两个声母。
package.path = "./lua/?.lua;" .. package.path
if not utf8 then
  utf8 = { len = function(text) local _, count = text:gsub("[^\128-\191]", ""); return count end }
end
package.loaded["snow.snow"] = { current = function(context) return context.input end }
package.loaded["snow.bihua"] = { codes = function() return { "12" }, true end }
local filter = require "snow.shape_filter"

local auxiliary_env = {
  shape_elements = { lookup = function() return "木" end },
  shape_mapping = { ["木"] = "a" },
}
local accepted, prompt = filter.handle_candidate("某", "e", auxiliary_env, { id = "snow_sipin" })
assert(accepted and prompt == " 笔 一")
for _, id in ipairs({ "snow_lanpin", "snow_sanpin" }) do
  accepted, prompt = filter.handle_candidate("某", "v", auxiliary_env, { id = id, current = "mou" })
  assert(accepted and prompt == " 笔 一", id .. ": " .. tostring(prompt))
end
accepted, prompt = filter.handle_candidate("某", "1a", auxiliary_env, { id = "snow_sipin" })
assert(accepted and prompt == " 部 A")
auxiliary_env.shape_mapping["木"] = "A"
accepted, prompt = filter.handle_candidate("某", "vaav", auxiliary_env, { id = "snow_yipin" })
assert(accepted and prompt == " A", "冰雪一拼的重复键仍须转成有编码含义的大写字母")

local function check(text, current, original, prompt, expected, short_character)
  local candidate = { text = text, preedit = original }
  local context = {
    input = current,
    get_property = function(_, key) return key == "shape_input" and "o" or "" end,
    composition = { toSegmentation = function() return { back = function() return nil end } end },
  }
  local env = { engine = { schema = { schema_id = "snow_landao" }, context = context } }
  filter.handle_candidate = function() return true, prompt, nil, short_character end
  local emitted = 0
  _G.yield = function(row)
    emitted = emitted + 1
    assert(row == candidate and row.preedit == expected, row.preedit)
  end
  filter.func({ iter = function()
    local done = false
    return function() if not done then done = true; return candidate end end
  end }, env)
  assert(emitted == 1)
end
check("也许", "yx", "y x", " 形 O", "y x 形 O")
check("把", "ba", "b a", " 形 A", "b 形 A", true)
check("把", "ba", "b a", " 调 A", "b 调 A", true)
check("把", "bo", "b o", " 笔 O", "b 笔 O", true)
check("嗯", "re", "r e", " 形 Oi", "r e 形 Oi")
print("shape preedit: 声辅缩写、普通单字、二字词、笔画、部首及一拼编码大小写通过")
