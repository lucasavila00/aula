//! The random bytes: those of a token, of a cookie or of a link id.

use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;

use crate::Failure;

/// A new secret of 256 bits, of characters that a URL and a cookie can have.
///
/// # Errors
///
/// The system gives no random bytes.
pub fn random() -> Result<String, Failure> {
    Ok(BASE64_URL_SAFE_NO_PAD.encode(random_bytes::<32>()?))
}

/// `BYTES` random bytes.
///
/// # Errors
///
/// The system gives no random bytes.
pub fn random_bytes<const BYTES: usize>() -> Result<[u8; BYTES], Failure> {
    let mut bytes = [0; BYTES];
    getrandom::fill(&mut bytes)?;
    Ok(bytes)
}
