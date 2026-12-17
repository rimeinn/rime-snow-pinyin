-- 内核运行时语义
-- librime 1.16 起采用全码长度积分；旧内核没有可扣除的代理填充积分。

local runtime = {}

---@param version string
---@return boolean
function runtime.has_quality_length(version)
  local major, minor = version:match("(%d+)%.(%d+)")
  -- 无版本 API 的测试替身沿用当前行为，不把未知版本误认成旧内核。
  if not major then return true end
  return tonumber(major) > 1 or tonumber(major) == 1 and tonumber(minor) >= 16
end

runtime.quality_length = runtime.has_quality_length(
  rime_api and rime_api.get_rime_version and rime_api.get_rime_version() or "")

return runtime
