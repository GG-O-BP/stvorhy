// X [rows, inner] times W [columns, inner] transposed. Each lane computes
// 4x4 outputs from a 32x32 tile. Widths of all model projections divide by 4.
struct Dims { rows: u32, cols: u32, width: u32, pad: u32 }
@group(0) @binding(0) var<storage, read> x: array<vec4f>;
@group(0) @binding(1) var<storage, read> weight: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> y: array<vec4f>;
@group(0) @binding(3) var<uniform> dim: Dims;
var<workgroup> a: array<vec4f, 256>;
var<workgroup> b: array<vec4f, 256>;

@compute @workgroup_size(8,8)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_id) tid: vec3u) {
    let row = group.y * 32u;
    let col = group.x * 32u;
    var sum: array<vec4f, 4>;
    for (var k = 0u; k < dim.width; k += 8u) {
        let j = k + tid.x;
        for (var i = 0u; i < 4u; i++) {
            let r = tid.y * 4u + i;
            let p = r * 8u + tid.x;
            a[p] = vec4f(0.);
            b[p] = vec4f(0.);
            if (j < dim.width && row+r < dim.rows) { a[p] = x[(row+r)*dim.width+j]; }
            if (j < dim.width && col+r < dim.cols) { b[p] = weight[(col+r)*dim.width+j]; }
        }
        workgroupBarrier();
        for(var p = 0u; p < 8u; p++) {
            let bi = tid.x * 32u + p;
            let w = mat4x4f(b[bi], b[bi+8u], b[bi+16u], b[bi+24u]);
            for(var i = 0u; i < 4u; i++) {
                sum[i] += a[tid.y*32u+i*8u+p] * w;
            }
        }
        workgroupBarrier();
    }
    let c = col + tid.x * 4u;
    for (var i = 0u; i < 4u; i++) {
        let r = row + tid.y * 4u + i;
        if (r < dim.rows && c < dim.cols) { y[(r*dim.cols+c)/4u] = sum[i]; }
    }
}
