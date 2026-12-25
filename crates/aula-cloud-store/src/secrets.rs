//! The secrets: a token, a cookie or the key of a link.

use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;

use crate::Failure;

/// A new secret of 256 bits.
///
/// # Errors
///
/// The system gives no random bytes.
pub fn random() -> Result<String, Failure> {
    secret::<32>()
}

/// A new secret of `BYTES` random bytes, of characters that a URL and a cookie can have.
///
/// # Errors
///
/// The system gives no random bytes.
pub fn secret<const BYTES: usize>() -> Result<String, Failure> {
    let mut bytes = [0; BYTES];
    getrandom::fill(&mut bytes)?;
    Ok(BASE64_URL_SAFE_NO_PAD.encode(bytes))
}
