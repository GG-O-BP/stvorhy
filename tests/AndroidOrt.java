import ai.onnxruntime.*;
import java.nio.*;
import java.security.MessageDigest;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;

/** Isolated command-line test on an offline AVD. Match ort_bench.py's synthetic feeds. */
public final class AndroidOrt {
    private static OnnxTensor feed(OrtEnvironment env, String model, String key, TensorInfo info)
            throws OrtException {
        long[] shape = info.getShape();
        String[] names = info.getDimensionNames();
        int size = 1;
        for (int i = 0; i < shape.length; i++) {
            if (shape[i] < 0) {
                switch (names[i]) {
                    case "samples": case "num_samples": shape[i] = 16000; break;
                    case "T": case "frames": shape[i] = 128; break;
                    case "N": shape[i] = model.equals("linkseg") ? 16 : 1; break;
                    default: shape[i] = 1;
                }
            }
            size = Math.multiplyExact(size, Math.toIntExact(shape[i]));
        }
        if (info.type == OnnxJavaType.INT64) {
            LongBuffer values = ByteBuffer.allocateDirect(size * 8).order(ByteOrder.nativeOrder()).asLongBuffer();
            for (int i = 0; i < size; i++) values.put(i, key.equals("y") ? 0L : 128L);
            return OnnxTensor.createTensor(env, values, shape);
        }
        if (info.type != OnnxJavaType.FLOAT) throw new IllegalArgumentException(info.toString());
        FloatBuffer values = ByteBuffer.allocateDirect(size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        for (int i = 0; i < size; i++)
            values.put(i, (float)(key.equals("fmin") ? 46.875 : key.equals("fmax") ? 2093.75 : 0.25 * Math.sin(i * .08639)));
        return OnnxTensor.createTensor(env, values, shape);
    }

    private static String hash(ByteBuffer view) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        md.update(view.duplicate());
        StringBuilder s = new StringBuilder();
        for (byte b : md.digest()) s.append(String.format(Locale.ROOT, "%02x", b));
        return s.toString();
    }

    private static void measure(OrtEnvironment env, String path, String model, String provider, int repeats)
            throws Exception {
        JSONObject row = new JSONObject().put("model", model).put("provider", provider);
        Map<String, OnnxTensor> feeds = new LinkedHashMap<>();
        try (OrtSession.SessionOptions opts = new OrtSession.SessionOptions()) {
            opts.setIntraOpNumThreads(provider.equals("cpu2") ? 2 : 1);
            if (provider.equals("xnnpack")) opts.addXnnpack(Collections.singletonMap("intra_op_num_threads", "1"));
            final long start = System.nanoTime();
            try (OrtSession session = env.createSession(path, opts)) {
                row.put("init", (System.nanoTime() - start) * 1e-6);
                for (Map.Entry<String, NodeInfo> entry : session.getInputInfo().entrySet()) {
                    String key = entry.getKey();
                    feeds.put(key, feed(env, model, key, (TensorInfo)entry.getValue().getInfo()));
                }
                JSONArray times = new JSONArray();
                JSONObject hashes = new JSONObject();
                for (int n = 0; n <= repeats; n++) {
                    long tick = System.nanoTime();
                    try (OrtSession.Result result = session.run(feeds)) {
                        times.put((System.nanoTime() - tick) * 1e-6);
                        if (n == 0 || n == repeats) {
                            for (Map.Entry<String, OnnxValue> e : result) {
                                OnnxTensor tensor = (OnnxTensor)e.getValue();
                                ByteBuffer bytes = tensor.getByteBuffer().order(ByteOrder.nativeOrder());
                                if (tensor.getInfo().type == OnnxJavaType.FLOAT) {
                                    FloatBuffer floats = bytes.asFloatBuffer();
                                    while (floats.hasRemaining()) {
                                        if (!Float.isFinite(floats.get())) throw new ArithmeticException(e.getKey());
                                    }
                                }
                                String value = hash(bytes);
                                if (n == 0) hashes.put(e.getKey(), value);
                                else if (!hashes.getString(e.getKey()).equals(value)) row.put("changed", true);
                            }
                        }
                    }
                }
                row.put("times", times).put("hashes", hashes);
            }
        } catch (Exception | LinkageError e) {
            row.put("error", e.toString());
        } finally {
            for (OnnxTensor input : feeds.values()) input.close();
        }
        System.out.println("ORT " + row);
    }

    public static void main(String[] args) throws Exception {
        OrtEnvironment env = OrtEnvironment.getEnvironment();
        env.setTelemetry(false);
        for (String provider : args[3].split(","))
            measure(env, args[0], args[1], provider, Integer.parseInt(args[2]));
    }
}
