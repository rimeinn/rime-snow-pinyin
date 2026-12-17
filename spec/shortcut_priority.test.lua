package.path = "./lua/?.lua;" .. package.path
package.loaded["snow.snow"] = { current = function(ctx) return ctx.input end }
local filter = require "snow.shortcut_priority"
local context = { input = "", key = "", get_property = function(self, name) return name == "snow_connector" and self.key or "" end }
local data = {words = {["因为"]="wjo", ["因而"]="wjoo", ["因此"]="wrJ"}, codes = {wjo="因为", wjoo="因而", wrJ="因此"}, costs = {["因为"]=3,["因而"]=4,["因此"]=4}}
local env = {engine={context=context},shortcut_owners=data}
local function run(code, kind, words, key)
 context.input, context.key = code, key or ""
 local output, index = {}, 0
 yield = function(candidate) output[#output+1] = candidate.text; assert(candidate.quality==42) end
 filter.func({iter=function() return function()
  index=index+1; if words[index] then return {text=words[index],type=kind,quality=42} end
 end end},env)
 return table.concat(output,"|")
end
assert(run("wjo","initial_pair",{"因为","因而"})=="因为|因而")
assert(run("wjoo","initial_pair",{"因为","因而","因此"})=="因而|因为|因此")
assert(run("wjooa","initial_pair",{"因为","因而","引进"})=="引进|因为|因而")
assert(run("wrjw","phrase",{"因为","因此"})=="因为|因此", "标准四码不让位")
assert(run("wrjwe","phrase",{"因为","因此"})=="因为|因此", "标准四码补辅不让位")
assert(run("wrj","short_pair",{"因为","引进"})=="因为|引进", "ABA 不参加普通简词的跨入口人工分工")
assert(run("wrj","phrase",{"我认为","因为"})=="我认为|因为", "三字词不受影响")
assert(run("wr","connector_match",{"因为","因此"},"j")=="因此|因为")
assert(run("wr","phrase",{"因为","因此"},"j")=="因为|因此", "连接前的底层翻译不重排")
assert(run("wjoo","initial_pair",{"因为"})=="因为", "无替代项仍可输入")
local words={}; for i=1,101 do words[i]="因为" end; words[102]="因而"
assert(run("wjoo","initial_pair",words):sub(1,#"因为")=="因为", "扫描预算耗尽保留原序")
assert(not filter.needs_postponing({text="因为",type="initial_pair"},"wjo",context,nil))
print("shortcut_priority.test.lua: passed")

local order = require "snow.shortcut_order"
local rows = {{text="因为",type="initial_pair",quality=42},{text="因而",type="initial_pair",quality=41}}
context.key = ""
order.protect(rows, function(candidate) return filter.needs_postponing(candidate,"wjoo",context,data) end,"∅")
assert(rows[1].text == "因而" and rows[2].text == "因为" and rows[1].quality == 41)
-- 首选让位只能重排自由候选，英数字母固定位不能被挪到首位。
local pinned_rows = {
  {text="别", comment=""}, {text="B", comment="📌"},
  {text="b", comment="📌"}, {text="憋", comment=""},
}
order.protect(pinned_rows, function(candidate) return candidate.text == "别" end, "∅")
assert(pinned_rows[1].text == "憋" and pinned_rows[2].text == "B"
  and pinned_rows[3].text == "b" and pinned_rows[4].text == "别", "固定候选位置必须保留")
local stream_rows = {
  {text="别",comment=""}, {text="B",comment="📌"},
  {text="b",comment="📌"}, {text="憋",comment=""},
}
local stream_output, stream_index = {}, 0
yield = function(candidate) stream_output[#stream_output+1] = candidate.text end
order.stream({iter=function() return function()
  stream_index=stream_index+1; return stream_rows[stream_index]
end end}, function(candidate) return candidate.text == "别" end)
assert(table.concat(stream_output,"|") == "憋|B|b|别", "流式让位也必须保留固定位")

local one_key = { words = {}, codes = {}, costs = {}, single_codes = { ["我"] = "y" } }
assert(not filter.needs_postponing({ text = "我", type = "phrase" }, "y", context, one_key))
assert(filter.needs_postponing({ text = "我", type = "phrase" }, "wo", context, one_key))
assert(not filter.needs_postponing({ text = "我", type = "phrase" }, "wo", context, { words = {}, codes = {}, costs = {} }))
assert(filter.needs_postponing({ text = "的", type = "phrase" }, "dh", context, one_key), "21×26 二码时「的」必须让位")
assert(filter.needs_postponing({ text = "了", type = "phrase" }, "lm", context, one_key), "21×26 二码时「了」必须让位")
assert(not filter.needs_postponing({ text = "的", type = "phrase" }, "dhu", context, one_key), "三码起「的」不再让位")
assert(not filter.needs_postponing({ text = "了", type = "phrase" }, "lma", context, one_key), "三码起「了」不再让位")

local multi = { words = { ["不然的话"] = "brH" }, codes = { brH = "不然的话" }, costs = { ["不然的话"] = 4 } }
context.key = "h"
assert(not filter.needs_postponing({text="不然的话",type="connector_match"},"br",context,multi))
assert(filter.needs_postponing({text="不然的话",type="connector_match"},"brd",context,multi))
context.key = ""
assert(filter.needs_postponing({text="不然的话",type="short_phrase"},"brdh",context,multi))
assert(not filter.needs_postponing({text="不然的话",type="phrase"},"brdh",context,multi), "标准多字词路径保留")

data.easy_words = { ["不是"] = "b[", ["人人"] = "r]" }
assert(run("buvi", "phrase", {"不是", "不适"}) == "不是|不适", "[ 默认候选不能干预标准路径的频率和学习")
assert(run("rdrd", "phrase", {"人人", "仁人"}) == "仁人|人人", "叠字入口仍按审阅名单让位")
assert(run("buvi", "phrase", {"因为", "不适"}) == "因为|不适", "普通简词不影响标准路径")
assert(run("buv", "short_pair", {"不是", "不适"}) == "不是|不适", "ABA 不因 [ 默认首选额外让位")
assert(run("b", "connector_match", {"不是", "必是"}, "[") == "不是|必是", "易记词保留自己的快捷入口")
assert(run("bu", "connector_match", {"不是", "必是"}, "[") == "不是|必是", "旧 [ 名单不能额外强制连接结果让位")
assert(run("bu", "phrase", {"不是", "不适"}, "[") == "不是|不适", "连接前的底层翻译不受白名单干预")

-- 即使误放了同名文件，经典方案也不读取当前六套的易记名单。
local original_open = io.open
rime_api = { get_user_data_dir = function() return "/fixture" end }
io.open = function(path)
  assert(not path:find("easy_shortcuts", 1, true), "经典方案不得接入易记强避让")
  return { lines = function() return function() return nil end end, close = function() end }
end
for _, id in ipairs({ "snow_jiandao", "snow_sanpin" }) do
  local classic = filter.load(id)
  assert(classic and classic.easy_words == nil)
end
io.open = original_open
