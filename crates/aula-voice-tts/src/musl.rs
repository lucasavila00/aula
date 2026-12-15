//! ln x in float32, as musl computes it (its lookup-table version). AssemblyScript's `Mathf.log`
//! and ONNX Runtime's Log op in WebAssembly are the same code. sin, cos and sqrt come from `libm`
//! (also musl).

use crate::tables::LOGF_DATA_TAB;

/// ln x (AssemblyScript `Mathf.log`, musl `logf`).
pub fn logf(x: f32) -> f32 {
    const N_MASK: u32 = (1 << 4) - 1;
    let ln2 = f64::from_bits(0x3FE62E42FEFA39EF);
    let a0 = f64::from_bits(0xBFD00EA348B88334);
    let a1 = f64::from_bits(0x3FD5575B0BE00B6A);
    let a2 = f64::from_bits(0xBFDFFFFEF20A4123);
    let mut ux = x.to_bits();
    if ux.wrapping_sub(0x00800000) >= 0x7F800000 - 0x00800000 {
        if (ux << 1) == 0 {
            return f32::NEG_INFINITY;
        }
        if ux == 0x7F800000 {
            return x;
        }
        if (ux >> 31) != 0 || (ux << 1) >= 0xFF000000 {
            return f32::NAN; // musl: (x - x) / (x - x)
        }
        ux = (x * f32::from_bits(0x4B000000)).to_bits();
        ux = ux.wrapping_sub(23 << 23);
    }
    let tmp = ux.wrapping_sub(0x3F330000);
    let i = ((tmp >> (23 - 4)) & N_MASK) as usize;
    let k = (tmp as i32) >> 23;
    let iz = ux.wrapping_sub(tmp & (0x1FF << 23));
    let invc = f64::from_bits(LOGF_DATA_TAB[2 * i]);
    let logc = f64::from_bits(LOGF_DATA_TAB[2 * i + 1]);
    let z = f32::from_bits(iz) as f64;
    let r = z * invc - 1.0;
    let y0 = logc + k as f64 * ln2;
    let r2 = r * r;
    let mut y = a1 * r + a2;
    y += a0 * r2;
    y = y * r2 + (y0 + r);
    y as f32
}
