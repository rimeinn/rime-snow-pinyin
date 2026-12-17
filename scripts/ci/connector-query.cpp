// Actions-only research driver. Same locked librime, real menu read after every key.
// Research scoring requires isolated mode; reuse remains only for archived diagnosis.
#include "rime_api.h"
#include <dlfcn.h>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace fs = std::filesystem;
static std::string quote(const std::string& value) {
  std::string result = "\"";
  const char* hex = "0123456789abcdef";
  for (unsigned char c : value) {
    if (c == '"' || c == '\\') { result += '\\'; result += c; }
    else if (c < 32) { result += "\\u00"; result += hex[c >> 4]; result += hex[c & 15]; }
    else result += c;
  }
  return result + '"';
}
static std::string drain(RimeApi* api, RimeSessionId session) {
  RIME_STRUCT(RimeCommit, commit);
  std::string value;
  if (api->get_commit(session, &commit)) {
    if (commit.text) value = commit.text;
    api->free_commit(&commit);
  }
  return value;
}
static void options(RimeApi* api, RimeSessionId session) {
  api->set_option(session, "popping", true);
  api->set_option(session, "connector_mode", true);
  for (const char* name : {"buffered", "character", "ascii_mode", "full_shape", "traditionalization"})
    api->set_option(session, name, false);
}
int main(int argc, char** argv) {
  try {
    if (!std::getenv("GITHUB_ACTIONS") || std::string(std::getenv("GITHUB_ACTIONS")) != "true")
      throw std::runtime_error("Real candidate collection is allowed only in GitHub Actions");
    if (argc != 8) throw std::runtime_error("data schema runtime codes output reuse|isolated identity");
    const std::string data = fs::absolute(argv[1]).string(), schema = argv[2], expected = argv[3];
    const bool reuse = std::string(argv[6]) == "reuse";
    if (!reuse && std::string(argv[6]) != "isolated") throw std::runtime_error("Unknown session mode");
    auto api = rime_get_api();
    if (!api->get_version || std::string(api->get_version()) != expected) throw std::runtime_error("Runtime version mismatch");
    Dl_info loaded{};
    if (!dladdr(reinterpret_cast<void*>(rime_get_api), &loaded)) throw std::runtime_error("No loaded library identity");
    std::ofstream(argv[7]) << "{\"version\":" << quote(api->get_version()) << ",\"library\":" << quote(fs::canonical(loaded.dli_fname).string())
      << ",\"sessionMode\":" << quote(argv[6]) << "}\n";
    RIME_STRUCT(RimeTraits, traits);
    traits.shared_data_dir = data.c_str(); traits.user_data_dir = data.c_str();
    traits.app_name = "rime.snow.connector.review"; traits.min_log_level = 2;
    api->setup(&traits); api->initialize(&traits);
    if (api->start_maintenance(true)) api->join_maintenance_thread();
    auto create = [&]() {
      auto session = api->create_session();
      if (!session || !api->select_schema(session, schema.c_str())) throw std::runtime_error("Cannot select schema");
      options(api, session); return session;
    };
    auto session = reuse ? create() : 0;
    std::ifstream input(argv[4]); std::ofstream output(argv[5]);
    if (!input || !output) throw std::runtime_error("Cannot open query files");
    std::string code, preview_code; bool preview_active = false; size_t count = 0;
    while (std::getline(input, code)) {
      if (!code.empty() && code.back() == '\r') code.pop_back();
      if (code.empty()) throw std::runtime_error("Empty input");
      if (!reuse) session = create();
      const bool confirm_preview = reuse && preview_active && code == preview_code + " ";
      if (!confirm_preview) {
        api->clear_composition(session);
        if (!drain(api, session).empty()) throw std::runtime_error("Unconsumed commit before request");
        options(api, session);
      }
      std::string committed, preedit; std::vector<std::pair<std::string,std::string>> candidates;
      const std::string events = confirm_preview ? " " : code;
      for (unsigned char key : events) {
        if (key < 32 || key > 126 || key == '{' || key == '}') throw std::runtime_error("Only literal ASCII requests supported");
        api->process_key(session, key, key >= 'A' && key <= 'Z' ? 1 : 0);
        // Reading each menu preserves lazy filters' prefix history, as a front end does.
        RIME_STRUCT(RimeContext, context);
        candidates.clear(); preedit.clear();
        if (api->get_context(session, &context)) {
          if (context.composition.preedit) preedit = context.composition.preedit;
          for (int i = 0; i < context.menu.num_candidates && i < 6; i++) {
            const auto& c = context.menu.candidates[i];
            candidates.emplace_back(c.text ? c.text : "", c.comment ? c.comment : "");
          }
          api->free_context(&context);
        }
        committed += drain(api, session);
      }
      output << "{\"label\":\"fork\",\"schema\":" << quote(schema) << ",\"variant\":\"default\",\"code\":" << quote(code)
        << ",\"preedit\":" << (preedit.empty() ? "null" : quote(preedit)) << ",\"commit\":" << (committed.empty() ? "null" : quote(committed))
        << ",\"ranks\":{},\"candidates\":[";
      for (size_t i = 0; i < candidates.size(); i++) {
        if (i) output << ',';
        output << "{\"text\":" << quote(candidates[i].first) << ",\"comment\":" << quote(candidates[i].second) << '}';
      }
      output << "]}\n"; output.flush();
      preview_code = code;
      preview_active = committed.empty() && !candidates.empty() && code.back() != ' ';
      if (!reuse) api->destroy_session(session);
      if (++count % 1000 == 0) std::cout << "Observed " << count << " requests\n" << std::flush;
    }
    if (reuse) api->destroy_session(session);
    api->finalize();
    std::cout << "Completed " << count << " " << argv[6] << " requests\n";
    return 0;
  } catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
