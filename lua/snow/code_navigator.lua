-- 编码导航处理器
--
-- 键道、三拼会把多字词的辅码集中放在编码末尾，Rime 原生的“按音节移动”
-- 无法稳定对应到原始输入中的字位，因此根据当前候选字数还原逻辑字位。
-- 这里只解释 context.input 的光标位置；shape_processor 吞下的 B 键保存在
-- shape_input 中，不进入 context.input，不能据此推断键道候选的实际形码顺序。
-- 四拼、清韵、一拼则复用 Rime 原生音节边界；各方案均由此处理器提供物理循环移动。

local snow = require "snow.snow"

local navigator = {}

local auxiliary_keys = {
  a = true,
  i = true,
  o = true,
  u = true,
  v = true,
}

---@param input string
---@param word_length integer
---@param schema_id? string
---@return integer[]
function navigator.logical_positions(input, word_length, schema_id)
  local input_length = #input
  ---@type integer[]
  local positions = {}
  if input_length == 0 or word_length < 1 then
    return positions
  end

  if word_length == 1 then
    return { input_length }
  end

  if (schema_id == "snow_hedao" or schema_id == "snow_hepin" or schema_id == "snow_huandao")
      and input_length >= 3 and ("aeuio"):find(input:sub(2, 2), 1, true)
      and ("bpmfdtnlgkhjqwvxrzcsy"):find(input:sub(3, 3), 1, true) then
    if word_length == 2 and input_length == 3 then return { 2, 3 } end
    if word_length == 3 then
      -- S1 B2 S3 B1 B2 B3；返回该字最后一个已输入码位。
      return { input_length >= 4 and 4 or 1, input_length >= 5 and 5 or 2,
        input_length >= 6 and 6 or 3 }
    elseif word_length == 4 then
      -- S1 B2 S3 S4 B1 B4。
      return { input_length >= 5 and 5 or 1, 2, 3, input_length >= 6 and 6 or 4 }
    end
  end

  if word_length == 2 then
    if schema_id == "snow_liandao" and input_length >= 3
        and not auxiliary_keys[input:sub(2, 2)]
        and ("aviuo"):find(input:sub(3, 3), 1, true) then
      -- 莲道声声空桶反序为 B₁B₁B₂B₂。
      return { math.min(input_length, 4), input_length >= 5 and input_length or 2 }
    end
    if (schema_id == "snow_huandao" or schema_id == "snow_hepin") and input_length >= 3
        and not ("aeuio"):find(input:sub(2, 2), 1, true)
        and ("aeuio"):find(input:sub(3, 3), 1, true) then
      -- 鹮道与鹤拼标准二字词辅序均为 21，声声空桶反序为 B₁B₁B₂B₂。
      return { math.min(input_length, 4), input_length >= 5 and input_length or 2 }
    end
    if schema_id == "snow_hedao" and input_length >= 3
        and not ("aeuio"):find(input:sub(2, 2), 1, true)
        and ("aeuio"):find(input:sub(3, 3), 1, true) then
      -- 鹤道标准二字词辅序为 12，声声空桶反序为 B₂B₂B₁B₁。
      return { input_length >= 5 and input_length or 1, math.min(input_length, 4) }
    end
    if input_length >= 4 then
      positions[1] = 2
      positions[2] = 4
      local first_then_second = schema_id == "snow_landao"
          or schema_id == "snow_lanpin"
          or schema_id == "snow_jiandao"
          or schema_id == "snow_sanpin"
          or schema_id == "snow_hedao"
      if first_then_second then
        -- 当前双拼方案的二字全码：A1A1 A2A2 [B1 [B2]]。
        if input_length >= 5 then positions[1] = 5 end
        if input_length >= 6 then positions[2] = 6 end
      else
        -- 其他方案保留原顺序：A1A1 A2A2 [B2 [B1]]。
        if input_length >= 5 then positions[2] = 5 end
        if input_length >= 6 then positions[1] = 6 end
      end
      return positions
    end

    if input_length >= 2 and auxiliary_keys[input:sub(2, 2)] then
      -- 三拼 630：A1 B2 [B1]。
      positions[1] = input_length >= 3 and 3 or 1
      positions[2] = 2
      return positions
    end
  end

  if (schema_id == "snow_huandao"
      or schema_id == "snow_hedao"
      or schema_id == "snow_hepin")
      and word_length == 3 and input_length >= word_length then
    -- 21×26 标准三字主码为 AAAU；第 4 码属于第三字，后置辅码从第 5 码开始按 B1、B2 排列。
    positions[1] = input_length >= 5 and 5 or 1
    positions[2] = input_length >= 6 and 6 or 2
    positions[3] = input_length >= 4 and 4 or 3
    return positions
  end

  -- 简码无法恢复不存在的字位；已有的每个物理码位仍可作为逻辑落点。
  if input_length < word_length then
    for index = 1, input_length do
      positions[index] = index
    end
    return positions
  end

  -- 三字及以上按各方案的最优辅序还原字位；最多解释三个后置辅码。
  for index = 1, word_length do
    positions[index] = index
  end
  local auxiliary_count = math.min(input_length - word_length, 3)
  ---@type integer[]
  local auxiliary_positions
  if schema_id == "snow_liandao" and word_length == 3 then
    auxiliary_positions = { 2, 3, 1 }
  elseif schema_id == "snow_landao" and word_length == 3 then
    auxiliary_positions = { 2, 3, 1 }
  elseif schema_id == "snow_landao" and word_length == 4 then
    auxiliary_positions = { 2, 3 }
  elseif schema_id == "snow_liandao" and word_length == 4 then
    auxiliary_positions = { 1, 4 }
  elseif schema_id == "snow_lanpin" and word_length == 3 then
    auxiliary_positions = { 2, 1, 3 }
  elseif schema_id == "snow_lanpin" and word_length == 4 then
    auxiliary_positions = { 2, 1 }
  elseif schema_id == "snow_jiandao" and word_length == 3 then
    auxiliary_positions = { 2, 3, 1 }
  elseif schema_id == "snow_jiandao" and word_length == 4 then
    auxiliary_positions = { 2, 4 }
  elseif schema_id == "snow_sanpin" and word_length == 3 then
    auxiliary_positions = { 2, 1, 3 }
  elseif schema_id == "snow_sanpin" and word_length == 4 then
    auxiliary_positions = { 2, 3 }
  elseif schema_id == "snow_hedao" and word_length == 4 then
    auxiliary_positions = { 2, 4 }
  elseif schema_id == "snow_huandao" and word_length == 4 then
    auxiliary_positions = { 4, 2 }
  elseif schema_id == "snow_hepin"
      and word_length == 4 then
    auxiliary_positions = { 2, 1 }
  else
    -- 五字及以上词全部双拼方案统一按末两字 PL（倒数第二字、末字）取两辅。
    auxiliary_positions = { word_length - 1, word_length }
  end
  for index = 1, math.min(auxiliary_count, #auxiliary_positions) do
    positions[auxiliary_positions[index]] = word_length + index
  end
  return positions
end

---@param digit string
---@param word_length integer
---@return integer?
function navigator.index_for_digit(digit, word_length)
  local direct = {
    ["1"] = 1,
    ["4"] = 2,
    ["5"] = 3,
    ["6"] = 4,
  }
  local index = direct[digit]
  if index and index <= word_length then
    return index
  end
  return nil
end

---@class CodeNavigatorEnv: Env
---@field left_key KeyEvent
---@field next_key KeyEvent
---@field previous_key KeyEvent
---@field right_key KeyEvent
---@field snapshot_input string?
---@field snapshot_start integer?
---@field snapshot_end integer?
---@field positions integer[]?
---@field logical_index integer?
---@field uses_native_boundaries boolean
---@field logical_left_key KeyEvent
---@field logical_right_key KeyEvent

---@param env CodeNavigatorEnv
local function clear_snapshot(env)
  env.snapshot_input = nil
  env.snapshot_start = nil
  env.snapshot_end = nil
  env.positions = nil
  env.logical_index = nil
end

---@param context Context
---@param env CodeNavigatorEnv
---@return boolean
local function prepare_snapshot(context, env)
  if env.snapshot_input == context.input and env.snapshot_start and env.snapshot_end then
    return true
  end

  clear_snapshot(env)
  local segment = context.composition:toSegmentation():back()
  if not segment then return false end

  local start_pos = segment.start
  local end_pos = segment._end
  if end_pos <= start_pos then return false end

  env.snapshot_input = context.input
  env.snapshot_start = start_pos
  env.snapshot_end = end_pos

  local candidate = context:get_selected_candidate()
  if not candidate then return true end
  local word_length = utf8.len(candidate.text)
  if not word_length or word_length < 1 then return true end

  local input = context.input:sub(start_pos + 1, end_pos)
  env.positions = navigator.logical_positions(input, word_length, env.engine.schema.schema_id)
  for index, relative_pos in ipairs(env.positions) do
    if start_pos + relative_pos == context.caret_pos then
      env.logical_index = index
      break
    end
  end
  return true
end

---@param context Context
---@param env CodeNavigatorEnv
---@param position integer
local function move_to(context, env, position)
  context.caret_pos = position
  env.logical_index = nil
  if env.positions and env.snapshot_start then
    for index, relative_pos in ipairs(env.positions) do
      if env.snapshot_start + relative_pos == position then
        env.logical_index = index
        break
      end
    end
  end
end

---@param env CodeNavigatorEnv
function navigator.init(env)
  env.left_key = KeyEvent("Control+y")
  env.previous_key = KeyEvent("Control+u")
  env.next_key = KeyEvent("Control+i")
  env.right_key = KeyEvent("Control+o")
  env.logical_left_key = KeyEvent("Shift+Left")
  env.logical_right_key = KeyEvent("Shift+Right")
  local schema_id = env.engine.schema.schema_id
  env.uses_native_boundaries = schema_id == "snow_sipin" or schema_id == "snow_qingyun"
      or schema_id == "snow_yipin"
  clear_snapshot(env)
end

---@param key KeyEvent
---@param env CodeNavigatorEnv
function navigator.func(key, env)
  local context = env.engine.context
  if key:release() or not context:is_composing() then
    return snow.kNoop
  end

  local is_left = key:eq(env.left_key)
  local is_next = key:eq(env.next_key)
  local is_previous = key:eq(env.previous_key)
  local is_right = key:eq(env.right_key)
  local digit = nil
  if key.modifier == 0 and key.keycode >= 0x30 and key.keycode <= 0x39 then
    digit = string.char(key.keycode)
  end
  local is_direct = not env.uses_native_boundaries
      and (digit == "1" or digit == "4" or digit == "5" or digit == "6" or digit == "7")

  if not (is_left or is_next or is_previous or is_right or is_direct) then
    clear_snapshot(env)
    return snow.kNoop
  end
  if is_direct and not context:has_menu() then
    return snow.kNoop
  end
  -- 只有实际移动编码光标时才退出连接；Ctrl 候选导航仍保留原菜单。
  -- 先恢复核心候选，再按字数还原字位，避免把连接追加的字也算进编码。
  if context:get_property("snow_bracket") == "1" or context:get_property("snow_connector") ~= "" then
    for _, name in ipairs({ "snow_bracket", "snow_bracket_base", "snow_bracket_shape",
        "snow_connector", "snow_connector_base" }) do
      context:set_property(name, "")
    end
    context:refresh_non_confirmed_composition()
    clear_snapshot(env)
  end
  if not prepare_snapshot(context, env) then
    return snow.kNoop
  end
  if is_direct and #(env.positions or {}) <= 1 then
    -- 单字后的 1 仍交给辅助码处理器作为部首引导键。
    return snow.kNoop
  end

  local start_pos = env.snapshot_start or 0
  local end_pos = env.snapshot_end or #context.input
  if is_left then
    local position = context.caret_pos <= start_pos and end_pos or context.caret_pos - 1
    move_to(context, env, position)
    return snow.kAccepted
  elseif is_right then
    local position = context.caret_pos >= end_pos and start_pos or context.caret_pos + 1
    move_to(context, env, position)
    return snow.kAccepted
  end

  -- 四拼、清韵、一拼的音节边界由 Rime 的 navigator 精确掌握；转发方向键即可。
  -- 三拼和键道则继续使用下面按候选字数还原的逻辑字位。
  if env.uses_native_boundaries then
    env.engine:process_key(is_next and env.logical_right_key or env.logical_left_key)
    return snow.kAccepted
  end

  local positions = env.positions or {}
  if is_direct and digit then
    if digit == "7" then
      move_to(context, env, end_pos)
      return snow.kAccepted
    end
    local index = navigator.index_for_digit(digit, #positions)
    if not index or not positions[index] then
      return snow.kAccepted
    end
    move_to(context, env, start_pos + positions[index])
    return snow.kAccepted
  end

  if #positions == 0 then
    return snow.kAccepted
  end
  local index = env.logical_index
  if not index then
    index = is_next and 0 or 1
  end
  if is_next then
    index = index % #positions + 1
  else
    index = (index - 2) % #positions + 1
  end
  move_to(context, env, start_pos + positions[index])
  return snow.kAccepted
end

return navigator
