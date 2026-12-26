// Optional local reader. Input is decoded mono PCM at 16 kHz. The model is
// opened once for the entire recording, including any pause-separated takes.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>
#include <vector>
#include "whisper.h"

// Observe alternatives without changing the model distribution. Never send
// picture text to the decoder. At zero temperature there is one active path.
struct Candidate { int id; float gap; };
using Options = std::vector<Candidate>;
struct Window {
    int first;
    std::vector<Options> steps;
    std::vector<int> path;
};
using Windows = std::vector<Window>;
static void alternatives(whisper_context *ctx, whisper_state *state,
                         const whisper_token_data *tokens, int count, float *logits, void *data) {
    auto &windows = *static_cast<Windows *>(data);
    if (!count) windows.push_back({whisper_full_n_segments_from_state(state), {}, {}});
    if (windows.empty()) return;
    auto &steps = windows.back().steps;
    if (count != int(steps.size())) return;
    if (count) windows.back().path.push_back(tokens[count-1].id);
    steps.emplace_back();
    const int end = whisper_token_eot(ctx);
    const float best = *std::max_element(logits, logits + end);
    if (!std::isfinite(best)) return;
    auto &options = steps.back();
    for (int i = 0; i < end; ++i) {
        const float gap = best - logits[i];
        if (gap <= 1.6f) options.push_back({i,gap});
    }
    std::sort(options.begin(),options.end(),[](Candidate a,Candidate b){return a.gap<b.gap;});
    if (options.size()>4) options.resize(4);
}

// Byte offsets are local to one verified segment. Split UTF-8 tokens are
// allowed, so emit only hexadecimal bytes, never free-form extra text.
static std::string choices(whisper_context *ctx, int segment, const Windows &windows) {
    auto window = std::find_if(windows.rbegin(),windows.rend(),[&](const Window &w){return w.first<=segment;});
    if (window==windows.rend()) return {};
    int step=0;
    const int end=whisper_token_eot(ctx);
    // Consecutive timestamps can be collapsed between emitted segments.
    for (int j=window->first;j<segment;++j) {
        for (int k=0;k<whisper_full_n_tokens(ctx,j);++k) {
            const int id=whisper_full_get_token_id(ctx,j,k);
            if (id>=end) continue;
            while (step<int(window->path.size()) && window->path[step]>=end) ++step;
            if (step>=int(window->path.size()) || window->path[step++]!=id) return {};
        }
    }
    std::string raw,extra;
    for (int k=0;k<whisper_full_n_tokens(ctx,segment);++k) {
        const int id=whisper_full_get_token_id(ctx,segment,k);
        if (id>=whisper_token_eot(ctx)) continue;
        const std::string token=whisper_token_to_str(ctx,id);
        const int at=int(raw.size());
        raw+=token;
        while (step<int(window->path.size()) && window->path[step]>=end) ++step;
        if (step>=int(window->steps.size()) || (step<int(window->path.size()) && window->path[step]!=id)) return {};
        const auto &options=window->steps[step++];
        if (options.empty() || options[0].id!=id || token.empty() || token.size()>12) continue;
        for (auto entry:options) {
            if (entry.id==id) continue;
            const std::string candidate=whisper_token_to_str(ctx,entry.id);
            if (candidate.empty() || candidate.size()>12) continue;
            if (extra.size()>1024) break;
            extra+=std::to_string(at)+","+std::to_string(token.size())+","+
                   std::to_string(std::lround(entry.gap*100))+",";
            for (unsigned char byte:candidate) {
                constexpr char hex[]="0123456789abcdef";
                extra+=hex[byte>>4];
                extra+=hex[byte&15];
            }
            extra+=" ";
        }
    }
    if (raw!=whisper_full_get_segment_text(ctx,segment)) return {};
    return extra;
}

int main(int argc, char **argv) {
    if (argc < 4 || argc > 68) return 2;
    std::ifstream source(argv[2], std::ios::binary | std::ios::ate);
    if (!source || source.tellg() <= 0 || source.tellg() > 16000 * 182 * 2 || source.tellg() % 2) return 3;
    std::vector<int16_t> buffer(static_cast<size_t>(source.tellg()) / 2);
    source.seekg(0);
    if (!source.read(reinterpret_cast<char *>(buffer.data()), buffer.size() * 2)) return 3;
    std::vector<float> pcm;
    pcm.reserve(buffer.size());
    for (auto x : buffer) pcm.push_back(x / 32768.f);
    auto params = whisper_context_default_params();
    params.use_gpu = false;
    auto *ctx = whisper_init_from_file_with_params(argv[1], params);
    if (!ctx) return 4;
    auto p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    p.n_threads = 3;
    p.language = argv[3];
    p.no_context = true;
    p.print_progress = p.print_timestamps = p.print_realtime = false;
    p.temperature_inc = 0.f;
    p.suppress_nst = true;
    p.translate = false;
    Windows windows;
    if (std::getenv("PIXELOOP_SPEECH_OPTIONS")) {
        p.logits_filter_callback=alternatives;
        p.logits_filter_callback_user_data=&windows;
    }
    int start = 0, code = 0;
    for (int i = 4; i <= argc; ++i) {
        const long end = i == argc ? long(pcm.size()) : std::strtol(argv[i], nullptr, 10);
        if (end <= start || end > int(pcm.size())) { code = 5; break; }
        windows.clear();
        if (whisper_full(ctx, p, pcm.data() + start, end - start) != 0) { code = 6; break; }
        for (int j = 0; j < whisper_full_n_segments(ctx); ++j) {
            std::string text(whisper_full_get_segment_text(ctx, j));
            for (auto &ch : text) if (static_cast<unsigned char>(ch) < 32) ch = ' ';
            double sum = 0;
            int n = 0;
            for (int k = 0; k < whisper_full_n_tokens(ctx, j); ++k) {
                auto tok = whisper_full_get_token_data(ctx, j, k);
                if (tok.id >= whisper_token_eot(ctx)) continue;
                sum += std::log(std::max(1.e-6f, tok.p));
                ++n;
            }
            if (!n || text.empty()) continue;
            const auto from = start/16000. + whisper_full_get_segment_t0(ctx,j)/100.;
            const auto to = std::min(end/16000., start/16000. + whisper_full_get_segment_t1(ctx,j)/100.);
            std::printf("%.4f\t%.4f\t%.4f\t%.4f\t%s",from,to,std::exp(sum/n),
                whisper_full_get_segment_no_speech_prob(ctx,j),text.c_str());
            if (!windows.empty()) std::printf("\t%s",choices(ctx,j,windows).c_str());
            std::putchar('\n');
        }
        start = end;
    }
    whisper_free(ctx);
    return code;
}
