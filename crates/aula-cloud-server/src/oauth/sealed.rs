//! The refresh token of the issuer as the database has it: encrypted with AES-256-GCM, with a key that comes
//! from the client secret (HKDF). Who has only the database or a backup of it cannot read the token. After a
//! change of the secret, the server cannot read it either.

use aws_lc_rs::aead::{AES_256_GCM, Aad, NONCE_LEN, Nonce, RandomizedNonceKey};
use aws_lc_rs::error::Unspecified;
use aws_lc_rs::hkdf::{HKDF_SHA256, Salt};

/// What the key is for. Another use of the client secret has another key.
const USE: &[u8] = b"aula-cloud: the refresh tokens of the issuer";

fn key(secret: &str) -> Result<RandomizedNonceKey, Unspecified> {
    let mut key = [0; 32];
    let secret = Salt::new(HKDF_SHA256, &[]).extract(secret.as_bytes());
    secret.expand(&[USE], &AES_256_GCM)?.fill(&mut key)?;
    RandomizedNonceKey::new(&AES_256_GCM, &key)
}

/// Encrypts `token` for the grant with the code `code`: a new random nonce, then the text and its tag.
pub fn seal(secret: &str, code: &str, token: &str) -> Result<Vec<u8>, Unspecified> {
    let mut text = token.as_bytes().to_vec();
    let nonce = key(secret)?.seal_in_place_append_tag(Aad::from(code), &mut text)?;
    Ok([&nonce.as_ref()[..], &text].concat())
}

/// The token of `sealed`, or `None` when it is of another secret or of another grant.
pub fn open(secret: &str, code: &str, sealed: &[u8]) -> Option<String> {
    let (nonce, text) = sealed.split_first_chunk::<NONCE_LEN>()?;
    let (nonce, mut text) = (Nonce::assume_unique_for_key(*nonce), text.to_vec());
    let token = key(secret).ok()?.open_in_place(nonce, Aad::from(code), &mut text).ok()?;
    String::from_utf8(token.to_vec()).ok()
}
