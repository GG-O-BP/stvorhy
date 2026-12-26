// WebCodecs dispatches to the platform encoder. Probe the exact profile and
// dimensions separately for each stream before requesting hardware.
export async function encoderConfig(config: VideoEncoderConfig): Promise<VideoEncoderConfig> {
  const hardware: VideoEncoderConfig = { ...config, hardwareAcceleration: 'prefer-hardware' }
  try {
    if ((await VideoEncoder.isConfigSupported(hardware)).supported) return hardware
  } catch {
    /* keep the platform default on older WebViews */
  }
  return config
}
