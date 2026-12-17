package.path = "lua/?.lua;lua/?/init.lua;" .. package.path

rime_api = {
  get_user_data_dir = function() return "." end,
  get_rime_version = function() return "1.17.0" end,
}

ReverseLookup = function()
  return { lookup = function() return "" end }
end
Memory = function() return {} end
KeyEvent = function(repr) return { repr = repr } end
Candidate = function(kind, start, finish, text, comment)
  return {
    type = kind,
    start = start,
    _start = start,
    _end = finish,
    text = text,
    comment = comment or "",
    preedit = "",
    get_genuine = function(self) return self end,
  }
end

local snow = require "snow.snow"
local fix = require "snow.fix"
local qingyun = require "snow.qingyun"

local function make_env()
  local config = {
    get_int = function() return 6 end,
    get_bool = function() return false end,
    get_string = function() return nil end,
  }
  return {
    engine = {
      schema = { schema_id = "snow_qingyun", config = config },
      context = {
        input = "",
        get_option = function() return false end,
        get_property = function() return "" end,
        composition = {
          toSegmentation = function()
            return { back = function() return nil end }
          end,
        },
      },
    },
  }
end

local fix_env = make_env()
local qy_env = make_env()
fix.init(fix_env)
qingyun.init(qy_env)

assert(fix_env.dict == qy_env.fixed, "fix 与 qingyun 必须共用同一份只读固顶表")
assert(type(fix_env.dict["ba"]) == "string", "共享固顶表应保存扁平字符串而非每行子表")
assert(type(qy_env.reverse_lookup["八"]) == "string", "清韵反查表应保存扁平字符串而非每字子表")

local list = fix.get_customized_list(fix_env, "ba")
assert(#list == 3 and list[1] == "八" and list[2] == "8" and list[3] == "八",
  "fix.get_customized_list 必须正确拆分共享字符串条目")

-- 校验反查注释与更短固顶码注释行为与旧版表结构一致。
local emitted = {}
yield = function(cand) emitted[#emitted + 1] = cand end

local function run_qingyun(input, tag, cand)
  emitted = {}
  qy_env.engine.context.input = input
  qy_env.engine.context.composition = {
    toSegmentation = function()
      return {
        back = function()
          return {
            start = 0,
            _end = #input,
            has_tag = function(_, t) return t == tag end,
          }
        end,
      }
    end,
  }
  local done = false
  qingyun.func({
    iter = function()
      return function()
        if done then return nil end
        done = true
        return cand
      end
    end,
  }, qy_env)
  return emitted
end

-- 单字拼音候选应展示全部固顶码。
local pin_cand = Candidate("phrase", 0, 2, "会", "")
pin_cand.preedit = "[hu]"
local out1 = run_qingyun("hu", "abc", pin_cand)
assert(#out1 == 1 and out1[1].comment:find("r", 1, true) ~= nil, "单字拼音候选应包含固顶反查码")

-- 长编码候选只展示严格更短的固顶码。
local long_cand = Candidate("phrase", 0, 4, "会", "")
long_cand.preedit = "reyi"
local out2 = run_qingyun("reyi", "abc", long_cand)
assert(#out2 == 1 and out2[1].comment:find("r", 1, true) ~= nil, "更长编码应提示更短固顶码")

-- 一两键纯声母走一简十重提示并提前截断，非声母或三键不走短码分支。
local short_cand = Candidate("fixed", 0, 1, "会", "📍")
short_cand.preedit = "r"
local out3 = run_qingyun("r", "abc", short_cand)
assert(#out3 == 1 and out3[1].comment:find("a", 1, true) ~= nil, "单声母应生成一简十重提示")

-- 释放引用计数后清理缓存池。
local path = fix_env.dict_path
fix.fini(fix_env)
assert(snow.tsv_pool[path] ~= nil, "仍有消费者持有时不得释放共享表")
qingyun.fini(qy_env)
assert(snow.tsv_pool[path] == nil, "最后消费者释放后必须清理共享表")

print("ok")
