//! Use "-" for a stream of planar stereo blocks on stdin and mono on stdout.
//! Local parity check against reference stereo PCM and mono vocal arrays.
//! cargo run -p stvorhy-separation --example compare -- neri fixture-dir [cpu]
use std::{
    fs,
    io::{self, BufRead, Read, Write},
    path::PathBuf,
    sync::Arc,
    time::Instant,
};
use stvorhy_separation::{Model, Separator};
fn main() {
    let mut args = std::env::args().skip(1);
    let name = args.next().unwrap();
    let dir = PathBuf::from(args.next().unwrap());
    let gpu = args.next().as_deref() != Some("cpu");
    let model = match name.as_str() {
        "neri" => Model::Neri,
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        "gabor" => Model::Gabor,
        _ => panic!("Unknown model"),
    };
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../weights")
        .join(&name)
        .join(format!("{name}.bin"));
    let mut net = Separator::new(model, fs::read(path).unwrap(), 8, gpu, Arc::default()).unwrap();
    if dir.as_os_str() == "-" {
        let mut input = io::stdin().lock();
        let mut output = io::stdout().lock();
        let mut samples = vec![0f32; 2 * model.samples()];
        while !input.fill_buf().unwrap().is_empty() {
            input
                .read_exact(bytemuck::cast_slice_mut(&mut samples))
                .unwrap();
            let y = net.run(&samples).unwrap();
            output.write_all(bytemuck::cast_slice(&y)).unwrap();
            output.flush().unwrap();
        }
        return;
    }
    let x = fs::read(dir.join(format!("{name}.pcm"))).unwrap();
    let start = Instant::now();
    let y = net.run(bytemuck::cast_slice(&x)).unwrap();
    println!(
        "{name}: {} {:.2}s",
        net.device(),
        start.elapsed().as_secs_f32()
    );
    let bytes = fs::read(dir.join(format!("{name}.ref"))).unwrap();
    let target: &[f32] = bytemuck::cast_slice(&bytes);
    assert_eq!(target.len(), y.len());
    let err: f64 = y
        .iter()
        .zip(target)
        .map(|(a, b)| ((*a - *b) as f64).powi(2))
        .sum();
    let energy: f64 = target.iter().map(|&x| (x as f64).powi(2)).sum();
    println!("Reference SNR {:.2} dB", 10. * (energy / err).log10());
    assert!(err < energy * 1e-3);
}
