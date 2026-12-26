use super::Result;
use ort::{
    environment::Environment,
    ep::{self, ExecutionProvider, ExecutionProviderDispatch},
    session::Session,
    value::{DynValue, Tensor},
};
use serde::Deserialize;
use serde_json::json;
use std::{path::PathBuf, sync::OnceLock};

fn environment() -> Result<&'static Environment> {
    static ORT: OnceLock<Option<Environment>> = OnceLock::new();
    ORT.get_or_init(|| {
        let mut paths: Vec<PathBuf> = Vec::new();
        #[cfg(not(target_os = "android"))]
        if let Some(path) = std::env::var_os("ORT_DYLIB_PATH") {
            let path = PathBuf::from(path);
            if path.is_absolute() {
                paths.push(path)
            }
        }
        #[cfg(target_os = "windows")]
        paths.push("onnxruntime.dll".into());
        #[cfg(target_os = "macos")]
        paths.push("libonnxruntime.dylib".into());
        #[cfg(any(target_os = "linux", target_os = "android"))]
        paths.push("libonnxruntime.so".into());
        #[cfg(target_os = "linux")]
        paths.extend([
            "libonnxruntime.so.1".into(),
            "libonnxruntime.so.1.21".into(),
        ]);
        paths.iter().find_map(|p| {
            ort::init_from(p)
                .ok()?
                .with_name("stvorhy")
                .with_telemetry(false)
                .build()
                .ok()
        })
    })
    .as_ref()
    .ok_or_else(|| "native ONNX Runtime unavailable".into())
}

fn devices(_model: &str) -> Vec<ExecutionProviderDispatch> {
    let mut result = Vec::new();
    #[cfg(target_os = "android")]
    if ep::NNAPI::is_available().unwrap_or(false) {
        result.push(ep::NNAPI::default().with_disable_cpu(true).build());
    }
    #[cfg(any(target_os = "linux", target_os = "windows"))]
    {
        if ep::CUDA::is_available().unwrap_or(false) {
            result.push(ep::CUDA::default().with_tf32(false).build());
        }
        if ep::MIGraphX::is_available().unwrap_or(false) {
            result.push(ep::MIGraphX::default().build());
        }
        // Iris Xe / OpenVINO 2025.4.1 failed RMVPE during execution and
        // changed Beat This! and Romaji scores. Use the three fixed-shape
        // graphs verified against native CPU output (see tests/README.md).
        if matches!(_model, "mamba_b" | "mftfa_b" | "fcpe")
            && ep::OpenVINO::is_available().unwrap_or(false)
        {
            // Preserve the precision of the score thresholds.
            let mut gpu = ep::OpenVINO::default()
                .with_device_type("GPU")
                .with_precision("FP32")
                .with_dynamic_shapes(false);
            if let Some(cache) = std::env::var_os("STVORHY_OPENVINO_CACHE").map(PathBuf::from)
                && cache.is_absolute()
                && std::fs::create_dir_all(&cache).is_ok()
            {
                gpu = gpu.with_cache_dir(cache.to_string_lossy());
            }
            result.push(gpu.build());
        }
    }
    #[cfg(target_os = "windows")]
    if ep::DirectML::is_available().unwrap_or(false) {
        result.push(ep::DirectML::default().build());
    }
    #[cfg(target_os = "macos")]
    if ep::CoreML::is_available().unwrap_or(false) {
        result.push(ep::CoreML::default().build());
    }
    result
}

#[derive(Deserialize)]
pub struct Input {
    name: String,
    kind: String,
    dims: Vec<usize>,
}

pub struct Model {
    session: Session,
    provider: &'static str,
    threads: usize,
}

fn create(
    bytes: &[u8],
    threads: usize,
    provider: Option<ExecutionProviderDispatch>,
) -> Result<Session> {
    let mut builder = Session::builder(environment()?)?
        .with_intra_threads(threads)?
        .with_inter_threads(1)?
        .with_intra_op_spinning(false)?
        .with_inter_op_spinning(false)?;
    if let Some(ep) = provider {
        builder = builder
            .with_memory_pattern(false)?
            .with_execution_providers([ep.error_on_failure()])?;
    }
    Ok(builder.commit_from_memory(bytes)?)
}

impl Model {
    pub fn open(name: &str, serial: bool, load: &impl Fn(&str) -> Result<Vec<u8>>) -> Result<Self> {
        let path = format!("public/models/{name}.onnx");
        if !include_str!("../../../MODELS.sha256")
            .lines()
            .any(|s| s.split_whitespace().nth(1) == Some(&path))
        {
            return Err("unknown model".into());
        }
        environment()?;
        let bytes = load(name)?;
        // A call for each short microphone packet or decoder token doesn't
        // amortize GPU synchronization. Keep these graphs single-threaded.
        let large = matches!(
            name,
            "beats"
                | "fcpe"
                | "linkseg"
                | "mamba_b"
                | "mftfa_b"
                | "rmvpe"
                | "romaji"
                | "ko-encoder"
                | "zipa"
        );
        let threads = if !large || serial || name == "rmvpe" {
            1
        } else {
            std::thread::available_parallelism().map_or(1, |n| (n.get() / 2).clamp(1, 4))
        };
        if large && !serial {
            for device in devices(name) {
                let provider = device.name();
                if let Ok(session) = create(&bytes, threads, Some(device)) {
                    return Ok(Self {
                        session,
                        provider,
                        threads,
                    });
                }
            }
        }
        Ok(Self {
            session: create(&bytes, threads, None)?,
            provider: "CPU",
            threads,
        })
    }
    pub fn info(&self) -> Result<Vec<u8>> {
        Ok(serde_json::to_vec(&json!({
            "provider":self.provider,"threads":self.threads,
            "inputNames":self.session.inputs().iter().map(|x|x.name()).collect::<Vec<_>>(),
            "outputNames":self.session.outputs().iter().map(|x|x.name()).collect::<Vec<_>>()
        }))?)
    }
    pub fn run(
        &mut self,
        name: &str,
        inputs: &[Input],
        data: &[u8],
        load: &impl Fn(&str) -> Result<Vec<u8>>,
    ) -> Result<Vec<u8>> {
        let result = self.execute(inputs, data);
        if self.provider == "CPU" || result.is_ok() {
            return result;
        }
        // Driver errors can occur on the first run or after a device loss.
        self.session = create(&load(name)?, self.threads, None)?;
        self.provider = "CPU";
        self.execute(inputs, data)
    }
    fn execute(&mut self, inputs: &[Input], mut data: &[u8]) -> Result<Vec<u8>> {
        if inputs.len() != self.session.inputs().len() {
            return Err("feed count".into());
        }
        let mut feeds: Vec<(&str, DynValue)> = Vec::new();
        for entry in inputs {
            if entry.dims.len() > 6 || entry.dims.iter().any(|&d| d == 0 || d > 2_000_000) {
                return Err("shape".into());
            }
            let count = entry
                .dims
                .iter()
                .try_fold(1usize, |n, &d| n.checked_mul(d))
                .ok_or("size")?;
            macro_rules! read {
                ($ty:ty) => {{
                    let size = count.checked_mul(size_of::<$ty>()).ok_or("bytes")?;
                    let (raw, tail) = data.split_at_checked(size).ok_or("truncated")?;
                    data = tail;
                    let values = bytemuck::pod_collect_to_vec::<u8, $ty>(raw);
                    Tensor::from_array((entry.dims.as_slice(), values))?.into_dyn()
                }};
            }
            let tensor = match entry.kind.as_str() {
                "float32" => read!(f32),
                "int64" => read!(i64),
                _ => return Err("input type".into()),
            };
            feeds.push((&entry.name, tensor))
        }
        if !data.is_empty() {
            return Err("trailing bytes".into());
        }
        let output = self.session.run(feeds)?;
        let mut fields = Vec::new();
        let mut arrays: Vec<&[u8]> = Vec::new();
        for name in output.keys() {
            let value = &output[name];
            macro_rules! write {
                ($ty:ty,$kind:literal) => {{
                    let (shape,values)=value.try_extract_tensor::<$ty>()?;
                    fields.push(json!({"name":name,"kind":$kind,"dims":&shape[..],"length":values.len()}));
                    arrays.push(bytemuck::cast_slice(values));
                }}
            }
            use ort::value::TensorElementType::*;
            match value.dtype().tensor_type() {
                Some(Float32) => write!(f32, "float32"),
                Some(Float64) => write!(f64, "float64"),
                Some(Int64) => write!(i64, "int64"),
                Some(Int32) => write!(i32, "int32"),
                _ => return Err("output type".into()),
            }
        }
        let header = serde_json::to_vec(&fields)?;
        let mut packet =
            Vec::with_capacity(4 + header.len() + arrays.iter().map(|v| v.len()).sum::<usize>());
        packet.extend_from_slice(&(header.len() as u32).to_le_bytes());
        packet.extend(header);
        for array in arrays {
            packet.extend_from_slice(array)
        }
        Ok(packet)
    }
}

// The decoder and joiner run once per 40 ms or token. Keep the autoregressive
// state native for this whole recognition window instead of crossing IPC for
// every frame. Ties, blank symbols and the initial two IDs match the worker.
pub fn korean(decoder: &mut Model, joiner: &mut Model, bytes: &[u8]) -> Result<Vec<u8>> {
    if bytes.is_empty() || bytes.len() > 4096 * 512 * 4 || !bytes.len().is_multiple_of(512 * 4) {
        return Err("encoder frames".into());
    }
    let mut history = [-1i64, 0];
    let mut predict = |context: [i64; 2]| -> Result<DynValue> {
        let input = Tensor::from_array(([1, 2], context.to_vec()))?;
        Ok(decoder
            .session
            .run(ort::inputs![input])?
            .remove("decoder_out")
            .ok_or("decoder")?)
    };
    let mut prediction = predict(history)?;
    let mut ids = Vec::new();
    for vector in bytes.chunks_exact(512 * 4) {
        let x = Tensor::from_array(([1, 512], bytemuck::pod_collect_to_vec::<u8, f32>(vector)))?;
        let scores = joiner
            .session
            .run(ort::inputs!["encoder_out"=>x,"decoder_out"=>&prediction])?;
        let (_, logits) = scores
            .get("logit")
            .ok_or("logits")?
            .try_extract_tensor::<f32>()?;
        if logits.len() != 5000 {
            return Err("vocab".into());
        }
        let best =
            (1..logits.len()).fold(0, |best, i| if logits[i] > logits[best] { i } else { best });
        ids.extend_from_slice(&(best as u32).to_le_bytes());
        if best >= 3 {
            history = [history[1], best as i64];
            prediction = predict(history)?;
        }
    }
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires a local ONNX Runtime and the packaged model files"]
    fn bundled_graphs() {
        let load = |name: &str| -> Result<Vec<u8>> {
            Ok(std::fs::read(format!(
                "{}/../../public/models/{name}.onnx",
                env!("CARGO_MANIFEST_DIR")
            ))?)
        };
        let mut decoder = Model::open("ko-decoder", false, &load).unwrap();
        let mut joiner = Model::open("ko-joiner", false, &load).unwrap();
        assert_eq!(
            korean(&mut decoder, &mut joiner, &[0; 512 * 4 * 5])
                .unwrap()
                .len(),
            5 * 4
        );
        drop((decoder, joiner));
        for file in include_str!("../../../MODELS.sha256")
            .lines()
            .filter_map(|s| s.split_whitespace().nth(1))
        {
            let Some(name) = file
                .strip_prefix("public/models/")
                .and_then(|s| s.strip_suffix(".onnx"))
            else {
                continue;
            };
            let mut model =
                Model::open(name, false, &load).unwrap_or_else(|e| panic!("{name}: {e}"));

            let mut inputs = vec![];
            let mut data = vec![];
            for port in model.session.inputs() {
                let dims: Vec<_> = port
                    .dtype()
                    .tensor_shape()
                    .unwrap()
                    .iter()
                    .enumerate()
                    .map(|(i, &size)| {
                        if size > 0 {
                            return size as usize;
                        }
                        if i == 0 {
                            return if name == "linkseg" { 16 } else { 1 };
                        }
                        if matches!(name, "swift-f0" | "rmvpe" | "romaji") {
                            16000
                        } else {
                            128
                        }
                    })
                    .collect();
                let count = dims.iter().product::<usize>();
                let kind =
                    if port.dtype().tensor_type() == Some(ort::value::TensorElementType::Int64) {
                        data.extend_from_slice(bytemuck::cast_slice(&vec![
                            if port.name() == "y" {
                                0i64
                            } else {
                                128
                            };
                            count
                        ]));
                        "int64"
                    } else {
                        for k in 0..count {
                            let x = match port.name() {
                                "fmin" => 46.875,
                                "fmax" => 2093.75,
                                _ => 0.25 * ((k as f32) * 0.08639).sin(),
                            };
                            data.extend_from_slice(&x.to_le_bytes());
                        }
                        "float32"
                    };
                inputs.push(Input {
                    name: port.name().to_owned(),
                    dims,
                    kind: kind.to_owned(),
                })
            }
            let packet = model
                .run(name, &inputs, &data, &load)
                .unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(packet.len() > 8);
            eprintln!("{name} {}", model.provider);
            if model.provider != "CPU" {
                let mut cpu = Model::open(name, true, &load).unwrap();
                let reference = cpu.run(name, &inputs, &data, &load).unwrap();
                let start = 4 + u32::from_le_bytes(packet[..4].try_into().unwrap()) as usize;
                assert_eq!(&packet[..start], &reference[..start]);
                assert_eq!(packet.len(), reference.len());
                let fields: Vec<serde_json::Value> =
                    serde_json::from_slice(&packet[4..start]).unwrap();
                let mut offset = start;
                for field in fields {
                    let kind = field["kind"].as_str().unwrap();
                    let length = field["length"].as_u64().unwrap() as usize;
                    let end = offset
                        + length
                            * if matches!(kind, "float64" | "int64") {
                                8
                            } else {
                                4
                            };
                    if kind == "float32" {
                        let values = |data: &[u8]| {
                            bytemuck::pod_collect_to_vec::<u8, f32>(&data[offset..end])
                        };
                        let mut delta = 0f32;
                        let mut scale = 0f32;
                        for (x, y) in values(&packet).into_iter().zip(values(&reference)) {
                            assert!(x.is_finite() && y.is_finite());
                            delta = delta.max((x - y).abs());
                            scale = scale.max(y.abs());
                        }
                        if model.provider == "OpenVINOExecutionProvider" {
                            assert!(delta < 0.0001, "{name}: {delta}")
                        }
                        eprintln!("  {} max difference {delta} (scale {scale})", field["name"]);
                    } else {
                        assert_eq!(&packet[offset..end], &reference[offset..end]);
                    }
                    offset = end;
                }
            }
        }
    }
}
