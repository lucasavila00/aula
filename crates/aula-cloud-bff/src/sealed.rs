//! What the server gives to others or to the database, and only it can read or make: encrypted with
//! AES-256-GCM-SIV, with a key that comes from `TOKEN_SIGNING_SECRET` (HKDF). A changed text does not open.
//! After a change of the secret, no text from before opens.
//!
//! The nonces are random, and anyone can make the server seal any number of texts. With SIV, two texts with
//! the same nonce do not weaken the key.

use aws_lc_rs::aead::{AES_256_GCM_SIV, Aad, NONCE_LEN, Nonce, RandomizedNonceKey};
use aws_lc_rs::error::Unspecified;
use aws_lc_rs::hkdf::{HKDF_SHA256, Salt};
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::answer::Failure;

/// What a sealed text is for. Each use has its own key: a text of one use does not open as another.
#[derive(Clone, Copy)]
pub enum Use {
    /// The refresh token of the issuer, in the row of its sign-in.
    Refresh,
    /// The registration of an MCP client: its id. A client keeps it with no end, so from aula v1 the text of its
    /// purpose never changes.
    Client,
    /// What a client asks for, in the consent page.
    Consent,
    /// A sign-in at the issuer for an MCP client, in the cookie of its browser.
    SignIn,
    /// A sign-in at the issuer for the web app, in the cookie of its browser.
    Login,
}

impl Use {
    fn name(self) -> &'static [u8] {
        match self {
            Self::Refresh => b"aula-cloud: the refresh tokens of the issuer",
            Self::Client => b"aula-cloud: the registrations of the MCP clients",
            Self::Consent => b"aula-cloud: the consent pages",
            Self::SignIn => b"aula-cloud: the sign-ins of the MCP clients",
            Self::Login => b"aula-cloud: the sign-ins of the web app",
        }
    }
}

fn key(secret: &str, purpose: Use) -> Result<RandomizedNonceKey, Unspecified> {
    let mut key = [0; 32];
    let secret = Salt::new(HKDF_SHA256, &[]).extract(secret.as_bytes());
    secret.expand(&[purpose.name()], &AES_256_GCM_SIV)?.fill(&mut key)?;
    RandomizedNonceKey::new(&AES_256_GCM_SIV, &key)
}

/// Encrypts `text`: a new random nonce, then the text and its tag. It opens only with the same `with`.
pub fn seal(secret: &str, purpose: Use, with: &str, text: &[u8]) -> Result<Vec<u8>, Unspecified> {
    let mut text = text.to_vec();
    let nonce = key(secret, purpose)?.seal_in_place_append_tag(Aad::from(with), &mut text)?;
    Ok([&nonce.as_ref()[..], &text].concat())
}

/// The text of `sealed`, or `None` when it is of another secret, another use or another `with`.
pub fn open(secret: &str, purpose: Use, with: &str, sealed: &[u8]) -> Option<Vec<u8>> {
    let (nonce, text) = sealed.split_first_chunk::<NONCE_LEN>()?;
    let (nonce, mut text) = (Nonce::assume_unique_for_key(*nonce), text.to_vec());
    let key = key(secret, purpose).ok()?;
    Some(key.open_in_place(nonce, Aad::from(with), &mut text).ok()?.to_vec())
}

/// `value` as `seal` encrypts it, in characters that a URL and a cookie can have.
pub fn seal_value(
    secret: &str,
    purpose: Use,
    with: &str,
    value: &impl Serialize,
) -> Result<String, Failure> {
    let sealed = seal(secret, purpose, with, &serde_json::to_vec(value)?)?;
    Ok(BASE64_URL_SAFE_NO_PAD.encode(sealed))
}

/// The value of a text of `seal_value`.
pub fn open_value<T: DeserializeOwned>(
    secret: &str,
    purpose: Use,
    with: &str,
    sealed: &str,
) -> Option<T> {
    let sealed = BASE64_URL_SAFE_NO_PAD.decode(sealed).ok()?;
    serde_json::from_slice(&open(secret, purpose, with, &sealed)?).ok()
}
