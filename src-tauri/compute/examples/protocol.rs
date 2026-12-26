//! Test pipe for tests/native_compute.mjs. No model or filesystem access.
use std::io::{Read, Write};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut request = vec![];
    std::io::stdin()
        .take(32 * 1024 * 1024 + 1)
        .read_to_end(&mut request)?;
    let result = stvorhy_compute::compute(1, false, &request, |_| Err("model".into()))?;
    std::io::stdout().write_all(&result)?;
    Ok(())
}
