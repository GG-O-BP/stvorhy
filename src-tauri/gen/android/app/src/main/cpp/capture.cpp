#include <jni.h>
#include <oboe/Oboe.h>
#include <array>
#include <memory>

// Only the capture executor calls these functions, including close. Never
// call JNI, allocate or encode base64 from an AAudio real-time callback.
namespace {
struct Capture {
    std::shared_ptr<oboe::AudioStream> stream;
    std::array<int16_t, 960> block;
    ~Capture() { if (stream) stream->close(); }
};
}

extern "C" JNIEXPORT jlong JNICALL
Java_com_ggobp_stvorhy_MicrophonePlugin_openOboe(JNIEnv*, jobject, jint device, jboolean raw) {
    auto mic = std::make_unique<Capture>();
    oboe::AudioStreamBuilder builder;
    builder.setAudioApi(oboe::AudioApi::AAudio)
        ->setDirection(oboe::Direction::Input)
        ->setDeviceId(device)
        ->setInputPreset(raw ? oboe::InputPreset::Unprocessed : oboe::InputPreset::VoiceRecognition)
        ->setPerformanceMode(oboe::PerformanceMode::LowLatency)
        ->setFormat(oboe::AudioFormat::I16)
        ->setChannelCount(1)
        ->setSampleRate(48000);
    if (builder.openStream(mic->stream) != oboe::Result::OK ||
        mic->stream->getAudioApi() != oboe::AudioApi::AAudio ||
        mic->stream->getDeviceId() != device ||
        mic->stream->getSampleRate() != 48000 ||
        mic->stream->requestStart() != oboe::Result::OK) return 0;
    return reinterpret_cast<jlong>(mic.release());
}

extern "C" JNIEXPORT jint JNICALL
Java_com_ggobp_stvorhy_MicrophonePlugin_readOboe(JNIEnv* env, jobject, jlong handle, jbyteArray bytes, jint device) {
    auto& mic = *reinterpret_cast<Capture*>(handle);
    const auto result = mic.stream->read(mic.block.data(), mic.block.size(), 100000000);
    if (!result || mic.stream->getDeviceId() != device || result.value() <= 0) return -1;
    const int size = result.value() * sizeof(int16_t);
    env->SetByteArrayRegion(bytes, 0, size, reinterpret_cast<const jbyte*>(mic.block.data()));
    return size;
}

extern "C" JNIEXPORT void JNICALL
Java_com_ggobp_stvorhy_MicrophonePlugin_closeOboe(JNIEnv*, jobject, jlong handle) {
    delete reinterpret_cast<Capture*>(handle);
}
