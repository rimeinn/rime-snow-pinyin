-- 拼音反查翻译器
-- 保持旧内核的拼音反查与部件、笔画翻译器之间的完整拼写优先级。

local runtime = require "snow.runtime"

---@class PinyinReverseEnv: Env
---@field translator Translator|nil
---@field tag string
---@field quality_offset number

local translator = {}

---@param env PinyinReverseEnv
function translator.init(env)
  env.translator = Component.Translator(env.engine, "pinyin", "script_translator")
  env.tag = env.engine.schema.config:get_string("pinyin/tag") or "pinyin"
  -- 1.13～1.15 的完整拼写质量分少 1；1.16 起原生已提供这项积分。
  env.quality_offset = runtime.quality_length and 0 or 1
end

---@param input string
---@param segment Segment
---@param env PinyinReverseEnv
function translator.func(input, segment, env)
  if not segment:has_tag(env.tag) or not env.translator then return end
  local result = env.translator:query(input, segment)
  if not result then return end
  for candidate in result:iter() do
    candidate.quality = candidate.quality + env.quality_offset
    yield(candidate)
  end
end

---@param env PinyinReverseEnv
function translator.fini(env)
  env.translator = nil
end

return translator
