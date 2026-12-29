// Native compute works even in WebKitGTK and background Android services
// without a WebGPU context. Keep a single device per separation job.
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
    mpsc,
};
use std::time::{Duration, Instant};
use wgpu::{util::DeviceExt, *};

pub struct Devices {
    ranked: Vec<Gpu>,
}

impl Devices {
    pub fn new(enabled: bool) -> Self {
        let mut adapters = if enabled {
            let instance = Instance::new(InstanceDescriptor::new_without_display_handle());
            pollster::block_on(instance.enumerate_adapters(Backends::all()))
        } else {
            Vec::new()
        };
        adapters.retain(|a| {
            let info = a.get_info();
            info.device_type != DeviceType::Cpu
                && !["llvmpipe", "swiftshader", "lavapipe"]
                    .iter()
                    .any(|s| info.name.to_lowercase().contains(s))
                && a.limits().max_storage_buffer_binding_size >= 32 * 1024 * 1024
                && a.limits().max_storage_buffers_per_shader_stage >= 3
        });
        if adapters.is_empty() {
            return Self { ranked: vec![] };
        }
        // Measure a projection on the actual worker pool. Staging and readback
        // often cost more than the multiply on mobile and integrated GPUs.
        let k = 384;
        let x = vec![1.; 1536 * k];
        let w = vec![0.5; k * k];
        let mut y = vec![0.; 1536 * k];
        let mut bench = |gpu: Option<&Gpu>| -> Option<Duration> {
            let mut best = Duration::MAX;
            for pass in 0..3 {
                y.fill(0.);
                let start = Instant::now();
                match gpu {
                    Some(gpu) => gpu.linear(&x, &w, k, &mut y)?,
                    None => super::layers::linear_cpu(&x, &w, k, &mut y),
                }
                if pass > 0 {
                    best = best.min(start.elapsed());
                }
                if !y.iter().all(|v| *v == 192.) {
                    return None;
                }
            }
            Some(best)
        };
        let cpu = bench(None).unwrap_or_default();
        let mut devices: Vec<_> = adapters
            .into_iter()
            .filter_map(Gpu::open)
            .filter_map(|gpu| {
                let time = bench(Some(&gpu))?;
                (time < cpu).then_some((time, gpu))
            })
            .collect();
        devices.sort_by_key(|(time, _)| std::cmp::Reverse(*time));
        Self {
            ranked: devices.into_iter().map(|(_, gpu)| gpu).collect(),
        }
    }

    pub fn linear(&mut self, x: &[f32], w: &[f32], k: usize, y: &mut [f32]) -> bool {
        while let Some(gpu) = self.ranked.last() {
            if gpu.linear(x, w, k, y).is_some() {
                return true;
            }
            self.ranked.pop();
        }
        false
    }
    pub fn name(&self) -> &str {
        self.ranked.last().map_or("CPU", |g| g.name.as_str())
    }
}

struct Gpu {
    device: Device,
    queue: Queue,
    pipeline: ComputePipeline,
    failed: Arc<AtomicBool>,
    name: String,
}
impl Gpu {
    fn open(adapter: Adapter) -> Option<Self> {
        let info = adapter.get_info();
        let limits = Limits {
            max_storage_buffer_binding_size: 32 * 1024 * 1024,
            ..Limits::downlevel_defaults()
        };
        let (device, queue) = pollster::block_on(adapter.request_device(&DeviceDescriptor {
            required_limits: limits,
            ..Default::default()
        }))
        .ok()?;
        let failed = Arc::new(AtomicBool::new(false));
        let flag = failed.clone();
        device.on_uncaptured_error(Arc::new(move |e: Error| {
            eprintln!("Separation GPU: {e}");
            flag.store(true, Ordering::Relaxed);
        }));
        let flag = failed.clone();
        device.set_device_lost_callback(move |_, _| flag.store(true, Ordering::Relaxed));
        let shader = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("Vocal projection"),
            source: ShaderSource::Wgsl(include_str!("linear.wgsl").into()),
        });
        let pipeline = device.create_compute_pipeline(&ComputePipelineDescriptor {
            label: None,
            layout: None,
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        if failed.load(Ordering::Relaxed) {
            return None;
        }
        let gpu = Self {
            device,
            queue,
            pipeline,
            failed,
            name: format!("{} ({:?})", info.name, info.backend),
        };
        let mut y = [0.; 36 * 36];
        gpu.linear(&[1.; 36 * 40], &[0.5; 36 * 40], 40, &mut y)?;
        if !y.iter().all(|v| *v == 20.) {
            return None;
        }
        eprintln!("Separation GPU: {}", gpu.name);
        Some(gpu)
    }

    fn linear(&self, x: &[f32], w: &[f32], k: usize, y: &mut [f32]) -> Option<()> {
        if self.failed.load(Ordering::Relaxed) {
            return None;
        }
        let (m, n) = (x.len() / k, w.len() / k);
        let input = |bytes: &[u8], usage| {
            self.device.create_buffer_init(&util::BufferInitDescriptor {
                label: None,
                contents: bytes,
                usage,
            })
        };
        let storage = |usage| {
            self.device.create_buffer(&BufferDescriptor {
                label: None,
                size: std::mem::size_of_val(y) as u64,
                usage,
                mapped_at_creation: false,
            })
        };
        let a = input(bytemuck::cast_slice(x), BufferUsages::STORAGE);
        let b = input(bytemuck::cast_slice(w), BufferUsages::STORAGE);
        let dest = storage(BufferUsages::STORAGE | BufferUsages::COPY_SRC);
        let read = storage(BufferUsages::COPY_DST | BufferUsages::MAP_READ);
        let dim = input(
            bytemuck::cast_slice(&[m as u32, n as u32, k as u32 / 4, 0]),
            BufferUsages::UNIFORM,
        );
        let group = self.device.create_bind_group(&BindGroupDescriptor {
            label: None,
            layout: &self.pipeline.get_bind_group_layout(0),
            entries: &[&a, &b, &dest, &dim]
                .into_iter()
                .enumerate()
                .map(|(i, buffer)| BindGroupEntry {
                    binding: i as u32,
                    resource: buffer.as_entire_binding(),
                })
                .collect::<Vec<_>>(),
        });
        let mut cmd = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = cmd.begin_compute_pass(&Default::default());
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.dispatch_workgroups(n.div_ceil(32) as u32, m.div_ceil(32) as u32, 1);
        }
        cmd.copy_buffer_to_buffer(&dest, 0, &read, 0, read.size());
        let ticket = self.queue.submit([cmd.finish()])?;
        let (tx, rx) = mpsc::channel();
        read.map_async(MapMode::Read, .., move |ok| {
            let _ = tx.send(ok);
        });
        self.device
            .poll(PollType::Wait {
                submission_index: Some(ticket),
                timeout: Some(Duration::from_secs(45)),
            })
            .ok()?;
        rx.recv_timeout(Duration::from_secs(2)).ok()?.ok()?;
        if self.failed.load(Ordering::Relaxed) {
            return None;
        }
        bytemuck::cast_slice_mut(y).copy_from_slice(&read.get_mapped_range(..).ok()?);
        read.unmap();
        y.iter().all(|s| s.is_finite()).then_some(())
    }
}
