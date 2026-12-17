-- 略码处理器

local snow = require "snow.snow"

---@class AbbreviationEnv: Env
---@field alt_repeat_key string|nil
---@field long_word_initials string|nil
---@field long_word_pattern string|nil

local processor = {}

---@param env AbbreviationEnv
function processor.init(env)
  local config = env.engine.schema.config
  env.alt_repeat_key = config:get_string("abbreviation/alt_repeat_key")
  if config:get_string("word_length/layout") == "21x26" then
    local initials = config:get_string("speller/initials") or ""
    env.long_word_initials = initials
    env.long_word_pattern = "^" .. ("[" .. initials .. "]"):rep(4) .. "[" .. initials:upper() .. "]*$"
  end
end

local lookup = {
  ["D"] = "的",
  ["L"] = "了",
  ["B"] = "不",
  ["F"] = "一",
  ["R"] = "啊",
  ["U"] = "呀",
  ["K"] = "了一",
}

local partial_lookup = {
  ["J"] = "了",
  ["P"] = "不",
  ["N"] = "里",
}

---@param key_event KeyEvent
---@param env AbbreviationEnv
function processor.func(key_event, env)
  local context = env.engine.context
  if env.long_word_initials and context:get_option("connector_mode") and not key_event:alt() then
    return snow.kNoop
  end
  local segment = context.composition:toSegmentation():back()
  if not segment or not segment:has_tag("abc") then
    return snow.kNoop
  end
  local selection = context:get_selected_candidate()
  if not selection then
    return snow.kNoop
  end
  local length = utf8.len(selection.text)
  if length >= 4 then
    return snow.kNoop
  end
  if key_event:release() or key_event:ctrl() or key_event:caps() then
    return snow.kNoop
  end
  local incoming = utf8.char(key_event.keycode)
  if key_event:alt() then
    -- 仅配置的纯 Alt 组合键复用完整重复略码，其他 Alt 按键继续放行。
    if key_event.modifier ~= snow.kAlt or incoming ~= env.alt_repeat_key
        or context:get_option("ascii_mode") then
      return snow.kNoop
    end
    incoming = "A"
  end
  local input = snow.current(context) or ""
  -- 21×26 显式长词续写优先于略码，与飞码开关和当前短词首选无关。
  if env.long_word_initials and env.long_word_pattern and incoming:match("^[A-Z]$")
      and env.long_word_initials:find(incoming:lower(), 1, true) and input:match(env.long_word_pattern) then
    return snow.kNoop
  end
  -- 弹出模式下，四码后的大写字母继续参与编码；短码仍使用略码功能。
  if context:get_option("popping") and input:match("^[a-z][a-z][a-z][a-z]+$") then
    return snow.kNoop
  end
  local text = selection.text
  -- 重复出来的部分，分别接在这个词的前面和后面
  local before, after = "", ""
  if incoming == "]" and length == 1 or incoming == "A" then -- 重复一字词、多字词
    after = text
  elseif lookup[incoming] ~= nil then -- 重复并插入
    after = lookup[incoming] .. text
  elseif partial_lookup[incoming] ~= nil then -- 插入并部分重复（ＡＸＡＢ）
    before = snow.sub(text, 1, 1) .. partial_lookup[incoming]
  elseif incoming == "G" then -- 只插入不重复（Ａ个Ｂ）
    ---@type string
    local replacement
    if length == 1 then
      replacement = text .. "个"
    else
      replacement = snow.sub(text, 1, 1) .. "个" .. snow.sub(text, 2, -1)
    end
    context:clear()
    snow.commit_text(env.engine, replacement)
    return snow.kAccepted
  elseif incoming == "E" then -- 重复词的首字
    before = snow.sub(text, 1, 1)
  elseif incoming == "T" then -- 在词前重复末字
    before = snow.sub(text, -1, -1)
  elseif incoming == "Y" then -- 在词后重复首字
    after = snow.sub(text, 1, 1)
  elseif incoming == "I" then -- 重复词的末字
    after = snow.sub(text, -1, -1)
  elseif incoming == "O" and length == 2 then -- 叠词重复二字词
    before, after = snow.sub(text, 1, 1), snow.sub(text, -1, -1)
  elseif incoming == "W" then -- Ａ着Ａ着
    after = "着" .. text .. "着"
  elseif incoming == "Q" then -- Ａ来Ａ去
    after = "来" .. text .. "去"
  else
    return snow.kNoop
  end
  -- 输入统计把重复出来的部分合起来记作一次上屏，略码键是它的编码，像顶功那样转给它
  snow.commit_text(env.engine, before, "")
  snow.handover = 1
  context:confirm_current_selection()
  context:commit()
  snow.handover = nil
  snow.commit_text(env.engine, after, before .. after)
  return snow.kAccepted
end

return processor
