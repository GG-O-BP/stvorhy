// Loopback only. Each connection owns its model, codec and causal history.
#include "cli.h"
#include "stream.h"
#include "httplib.h"

#include <algorithm>
#include <mutex>
#include <cmath>
#include <filesystem>
#include <iostream>
#include <random>

namespace {
using namespace std::string_literals;
constexpr int port = 1437;
constexpr auto frames = mrt::codec_frame_samples;
static_assert(frames == 1920 && mrt::codec_sample_rate == 48000 && mrt::max_stream_lead == 5);

bool local(const httplib::Request &req) {
    if (req.get_header_value("Host") != "127.0.0.1:" + std::to_string(port)) return false;
    const auto origin = req.get_header_value("Origin");
    return origin == "http://127.0.0.1:1421" || origin == "http://localhost:1421" ||
           origin == "http://127.0.0.1:1420" || origin == "http://localhost:1420" ||
           origin == "tauri://localhost" || origin == "https://tauri.localhost";
}

const char *codec = "spectrostream-mrt3-F32.gguf";

std::string weights(const std::string &quant) {
    return "magenta-realtime-3-base-"s + (quant == "q4" ? "Q4_K_M" : "Q8_0") + ".gguf";
}

void play(httplib::ws::WebSocket &ws, const std::string &backend, std::timed_mutex &device) {
    // Only accept known model and role IDs, never client paths. All PCM is
    // little-endian signed 16-bit, one ordered message per 40 ms block.
    std::string packet;
    if (ws.read(packet) != httplib::ws::ReadResult::Text) return;
    if (packet == "models") {
        const auto has = [](const char *id) {
            return std::filesystem::is_regular_file(codec) && std::filesystem::is_regular_file(weights(id));
        };
        ws.send("models "s + backend + (has("q4") ? " q4" : "") + (has("q8") ? " q8" : ""));
        return;
    }
    if (packet.size() != 4 ||
        (packet.substr(0, 3) != "q4 " && packet.substr(0, 3) != "q8 ") ||
        packet[3] < '0' || packet[3] > '6') return;
    const auto quant = packet.substr(0, 2);
    const int role = packet[3] - '0';
    // Let a previous connection finish its last inference on a model switch.
    std::unique_lock<std::timed_mutex> lock(device, std::chrono::seconds(2));
    if (!lock) {
        ws.send("busy"s);
        return;
    }
    mrt::OfflineRender settings{weights(quant), codec, backend};
    if (!std::filesystem::is_regular_file(settings.model_path) || !std::filesystem::is_regular_file(codec)) {
        ws.send("missing"s);
        return;
    }
    settings.sampling.seed = std::random_device{}();
    mrt::StreamControls controls{};
    // No text or reference audio. Token zero would request a specific style.
    controls.style.fill(-1);
    mrt::AccompanimentStream engine(settings, role, [controls] { return controls; });
    mrt::EarlyStream stream(engine, mrt::max_stream_lead);
    stream.warm_up();
    if (!ws.send("ready " + quant + " 5")) return;

    mrt::PCMFrame input{};
    std::array<char, frames * 4> stereo{};
    while (ws.read(packet) == httplib::ws::ReadResult::Binary && packet.size() == frames * 2) {
        for (int i = 0; i < frames; ++i) {
            const int lo = static_cast<uint8_t>(packet[2*i]);
            const int hi = static_cast<int8_t>(packet[2*i+1]);
            input[2*i] = input[2*i+1] = (lo + hi * 256) / 32768.f;
        }
        // The model predicts ahead. Take the next block before advancing.
        const auto output = stream.reply();
        for (size_t i = 0; i < output.size(); ++i) {
            if (!std::isfinite(output[i])) throw std::runtime_error("Invalid PCM");
            const auto value = static_cast<uint16_t>(std::lround(std::clamp(output[i] * 16384.f, -32768.f, 32767.f)));
            stereo[2*i] = static_cast<char>(value & 255);
            stereo[2*i+1] = static_cast<char>(value >> 8);
        }
        if (!ws.send(stereo.data(), stereo.size())) return;
        stream.advance(input);
    }
}
}

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    const std::string backend = argv[1];
    mrt::default_codec_precision(backend);
    std::timed_mutex device;
    httplib::Server server;
    server.set_tcp_nodelay(true);
    server.set_payload_max_length(4096);
    server.WebSocket("/stvorhy/mrt3/v1", [&](const httplib::Request &req, httplib::ws::WebSocket &ws) {
        if (!local(req)) return;
        try {
            play(ws, backend, device);
        } catch (const std::exception &error) {
            std::cerr << "MRT3: " << error.what() << std::endl;
            ws.send("failed"s);
        }
    });
    std::cout << "Stvorhy MRT3 " << backend << "  127.0.0.1:" << port << std::endl;
    if (!server.listen("127.0.0.1", port)) {
        std::cerr << "Could not start MRT3 on loopback" << std::endl;
        return 1;
    }
}
