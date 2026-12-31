//! The choice of the kernels for the CPU.
//!
//! A kernel has two forms. The portable form has the order of operations of ONNX Runtime and no fused
//! multiply-add: it gives the same bytes on every target, and WebAssembly has only this form. The wide form is for
//! native code: it uses the AVX2 and FMA instructions of an x86-64 CPU that has them, or the NEON instructions of
//! each arm64 CPU. It adds in another order, so its last bits are different.

#[cfg(any(test, feature = "test-support"))]
thread_local! {
    /// The kernels of this thread are the portable ones.
    static PORTABLE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Whether the kernels of this thread are the wide ones.
#[doc(hidden)]
#[inline]
pub fn is_wide() -> bool {
    #[cfg(target_arch = "x86_64")]
    let has = is_x86_feature_detected!("avx2") && is_x86_feature_detected!("fma");
    #[cfg(target_arch = "aarch64")]
    let has = true;
    #[cfg(not(any(target_arch = "x86_64", target_arch = "aarch64")))]
    let has = false;
    #[cfg(any(test, feature = "test-support"))]
    let has = has && !PORTABLE.get();
    has
}

/// Does `work` with the portable kernels, which give the bytes of WebAssembly.
#[cfg(any(test, feature = "test-support"))]
pub fn portable<T>(work: impl FnOnce() -> T) -> T {
    /// Sets the value from before, also after a panic.
    struct Before(bool);
    impl Drop for Before {
        fn drop(&mut self) {
            PORTABLE.set(self.0);
        }
    }
    let _before = Before(PORTABLE.replace(true));
    work()
}

/// `wide!(body(a: A, b: B) -> R)` calls `body(a, b)`, compiled for the wide registers of the CPU, when the kernels of
/// this thread are the wide ones, and returns its value from the function around it. Else it does nothing. `body` is
/// `#[inline(always)]`.
#[macro_export]
macro_rules! wide {
    ($body:ident $(::<$k:ident>)? ($($arg:ident: $ty:ty),* $(,)?) $(-> $out:ty)?) => {
        #[cfg(target_arch = "x86_64")]
        if $crate::is_wide() {
            #[target_feature(enable = "avx2,fma")]
            fn compiled$(<const $k: usize>)?($($arg: $ty),*) $(-> $out)? {
                $body$(::<$k>)?($($arg),*)
            }
            // SAFETY: `is_wide` says that the CPU has these instructions.
            #[allow(unsafe_code)]
            return unsafe { compiled$(::<$k>)?($($arg),*) };
        }
        #[cfg(not(target_arch = "x86_64"))]
        if $crate::is_wide() {
            return $body$(::<$k>)?($($arg),*);
        }
    };
}
