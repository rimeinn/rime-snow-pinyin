-- 原生词语查询复用
-- 声辅声及普通词路在代理码不变时复用惰性候选流，缓存按翻译器分别持有。

local query = {}

---@class SbsQueryEntry
---@field translation Translation|nil
---@field iterator fun(translation: Translation): Candidate?
---@field rows SbsQueryRow[]
---@field exhausted boolean
---@field reusable boolean
---@field views table<string, SbsQueryView>
---@field view_keys string[]

---@class SbsQueryRow
---@field candidate Candidate
---@field comment string
---@field preedit string
---@field memo table

---@class SbsQueryView
---@field rows SbsQueryRow[]
---@field scanned integer
---@field exhausted boolean

---@class SbsQueryCache
---@field entries table<string, SbsQueryEntry>
---@field keys string[]
---@field maximum_entries integer

---@param maximum_entries? integer
---@return SbsQueryCache
function query.new(maximum_entries)
  return { entries = {}, keys = {}, maximum_entries = maximum_entries or 2 }
end

---@param cache SbsQueryCache
function query.clear(cache)
  cache.entries = {}
  cache.keys = {}
end

---@param cache SbsQueryCache
---@param native Translator
---@param proxy string
---@param segment Segment
---@param prefix? string
---@param matches? fun(candidate: Candidate, memo: table): boolean
---@return Translation?, (fun(translation: Translation): Candidate?)?, (fun(candidate: Candidate): Candidate)?, (fun(): table)?
function query.open(cache, native, proxy, segment, prefix, matches)
  local key = tostring(segment.start) .. "\t" .. proxy
  local entry = cache.entries[key]
  if not entry or not entry.reusable then
    local translation = native:query(proxy, segment)
    if not translation then return nil end
    entry = { translation = translation, iterator = translation:iter(), rows = {},
      exhausted = false, reusable = true, views = {}, view_keys = {} }
    cache.entries[key] = entry
  end
  for index, value in ipairs(cache.keys) do
    if value == key then table.remove(cache.keys, index); break end
  end
  cache.keys[#cache.keys + 1] = key
  -- SBS 保留两个骨架；普通词最多同时命中 AUAU、AAAU 和 AAAA 三条代理。
  while #cache.keys > cache.maximum_entries do cache.entries[table.remove(cache.keys, 1)] = nil end
  local current = entry
  local view
  if prefix and matches then
    view = current.views[prefix]
    if not view then
      view = { rows = {}, scanned = 0, exhausted = false }
      current.views[prefix] = view
    end
    for position, value in ipairs(current.view_keys) do
      if value == prefix then table.remove(current.view_keys, position); break end
    end
    current.view_keys[#current.view_keys + 1] = prefix
    while #current.view_keys > 16 do current.views[table.remove(current.view_keys, 1)] = nil end
  end
  local index = 0
  ---@type SbsQueryRow|nil
  local pending
  local function read_row(position)
    local row = current.rows[position]
    if not row then
      if current.exhausted or not current.translation then return nil end
      local candidate = current.iterator(current.translation)
      if not candidate then
        current.exhausted = true
        return nil
      end
      row = { candidate = candidate, comment = candidate.comment, preedit = candidate.preedit, memo = {} }
      -- 极大词桶继续完整迭代，只停止留存；下一次查询重新打开，不能截断候选。
      if position <= 8192 then current.rows[position] = row else current.reusable = false end
    end
    return row
  end
  local function next_candidate()
    index = index + 1
    local row
    if view and matches then
      row = view.rows[index]
      while not row do
        if view.exhausted then return nil end
        view.scanned = view.scanned + 1
        local raw = read_row(view.scanned)
        if not raw then view.exhausted = true; return nil end
        if matches(raw.candidate, raw.memo) then
          row = raw
          if view.scanned <= 8192 then view.rows[#view.rows + 1] = row end
        end
      end
    else
      row = read_row(index)
      if not row then return nil end
    end
    pending = row
    return row.candidate
  end
  local function metadata()
    return pending and pending.memo or {}
  end
  local function copy_candidate(candidate)
    -- 只给真正通过辅码筛选的候选创建 Shadow，拒绝项直接跳过。
    -- comment/preedit 的 Lua setter 会落到 genuine，复用前恢复原生展示字段。
    if pending and pending.candidate == candidate then
      candidate.comment = pending.comment
      candidate.preedit = pending.preedit
    end
    return ShadowCandidate(candidate, candidate.type)
  end
  return current.translation, next_candidate, copy_candidate, metadata
end

return query
