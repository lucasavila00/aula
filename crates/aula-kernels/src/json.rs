//! A small JSON reader for the header of a weight file: objects, arrays, strings, numbers, true,
//! false and null. It refuses deep nesting, so a bad header cannot exhaust the stack.

/// A JSON value.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    /// `null`.
    Null,
    /// `true` or `false`.
    Bool(bool),
    /// A number: its value if it is a whole number from 0 to 2^32 written in digits only, else
    /// None; then its value as the nearest float64.
    Number(Option<u64>, f64),
    /// A string.
    String(String),
    /// An array.
    Array(Vec<Value>),
    /// An object: its keys and values in their order.
    Object(Vec<(String, Value)>),
}

impl Value {
    /// The value of `key` in an object.
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Object(fields) => fields.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }
    /// The string, if this is one.
    pub fn as_str(&self) -> Option<&str> {
        if let Value::String(s) = self { Some(s) } else { None }
    }
    /// The items, if this is an array.
    pub fn as_array(&self) -> Option<&[Value]> {
        if let Value::Array(a) = self { Some(a) } else { None }
    }
    /// The number, if it is a whole number from 0 to 2^32.
    pub fn as_count(&self) -> Option<usize> {
        match self {
            Value::Number(Some(n), _) => Some(*n as usize),
            _ => None,
        }
    }
    /// The number as the nearest float64, if this is a number.
    pub fn as_f64(&self) -> Option<f64> {
        if let Value::Number(_, value) = self { Some(*value) } else { None }
    }
    /// The value, if this is true or false.
    pub fn as_bool(&self) -> Option<bool> {
        if let Value::Bool(b) = self { Some(*b) } else { None }
    }
}

/// The value as JSON text, short: for error messages.
impl core::fmt::Display for Value {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Value::Null => f.write_str("null"),
            Value::Bool(b) => write!(f, "{b}"),
            Value::Number(_, value) => write!(f, "{value}"),
            Value::String(s) => write!(f, "{s:?}"),
            Value::Array(_) => f.write_str("an array"),
            Value::Object(_) => f.write_str("an object"),
        }
    }
}

const DEPTH: usize = 16;

/// Reads one JSON value that fills all of `text` (spaces around it are allowed).
pub fn parse(text: &[u8]) -> Result<Value, String> {
    let mut reader = Reader { text, at: 0 };
    let value = reader.value(0)?;
    reader.space();
    if reader.at != text.len() {
        return Err(format!("unexpected text at byte {}", reader.at));
    }
    Ok(value)
}

struct Reader<'a> {
    text: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn space(&mut self) {
        while matches!(self.text.get(self.at), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.at += 1;
        }
    }

    fn peek(&mut self) -> Result<u8, String> {
        self.space();
        self.text.get(self.at).copied().ok_or_else(|| "the text ends too early".to_string())
    }

    fn expect(&mut self, byte: u8) -> Result<(), String> {
        if self.peek()? != byte {
            return Err(format!("expected '{}' at byte {}", byte as char, self.at));
        }
        self.at += 1;
        Ok(())
    }

    fn word(&mut self, word: &str, value: Value) -> Result<Value, String> {
        if self.text[self.at..].starts_with(word.as_bytes()) {
            self.at += word.len();
            Ok(value)
        } else {
            Err(format!("unexpected text at byte {}", self.at))
        }
    }

    fn value(&mut self, depth: usize) -> Result<Value, String> {
        if depth > DEPTH {
            return Err("the JSON is nested too deeply".into());
        }
        match self.peek()? {
            b'{' => {
                self.at += 1;
                let mut fields = Vec::new();
                if self.peek()? == b'}' {
                    self.at += 1;
                    return Ok(Value::Object(fields));
                }
                loop {
                    let key = self.string()?;
                    self.expect(b':')?;
                    fields.push((key, self.value(depth + 1)?));
                    match self.peek()? {
                        b',' => self.at += 1,
                        b'}' => {
                            self.at += 1;
                            return Ok(Value::Object(fields));
                        }
                        _ => return Err(format!("expected ',' or '}}' at byte {}", self.at)),
                    }
                }
            }
            b'[' => {
                self.at += 1;
                let mut items = Vec::new();
                if self.peek()? == b']' {
                    self.at += 1;
                    return Ok(Value::Array(items));
                }
                loop {
                    items.push(self.value(depth + 1)?);
                    match self.peek()? {
                        b',' => self.at += 1,
                        b']' => {
                            self.at += 1;
                            return Ok(Value::Array(items));
                        }
                        _ => return Err(format!("expected ',' or ']' at byte {}", self.at)),
                    }
                }
            }
            b'"' => Ok(Value::String(self.string()?)),
            b't' => self.word("true", Value::Bool(true)),
            b'f' => self.word("false", Value::Bool(false)),
            b'n' => self.word("null", Value::Null),
            _ => self.number(),
        }
    }

    fn hex4(&mut self) -> Result<u32, String> {
        let hex = self.text.get(self.at..self.at + 4).ok_or("the text ends inside a string")?;
        let code =
            u32::from_str_radix(core::str::from_utf8(hex).map_err(|_| "bad \\u escape")?, 16)
                .map_err(|_| "bad \\u escape")?;
        self.at += 4;
        Ok(code)
    }

    fn string(&mut self) -> Result<String, String> {
        self.expect(b'"')?;
        let mut out = Vec::new();
        loop {
            let byte = *self.text.get(self.at).ok_or("the text ends inside a string")?;
            self.at += 1;
            match byte {
                b'"' => break,
                b'\\' => {
                    let escape = *self.text.get(self.at).ok_or("the text ends inside a string")?;
                    self.at += 1;
                    match escape {
                        b'"' | b'\\' | b'/' => out.push(escape),
                        b'n' => out.push(b'\n'),
                        b't' => out.push(b'\t'),
                        b'r' => out.push(b'\r'),
                        b'b' => out.push(8),
                        b'f' => out.push(12),
                        b'u' => {
                            let code = self.hex4()?;
                            let c = if (0xD800..0xDC00).contains(&code) {
                                if self.text.get(self.at) != Some(&b'\\')
                                    || self.text.get(self.at + 1) != Some(&b'u')
                                {
                                    return Err("bad \\u escape".into());
                                }
                                self.at += 2;
                                let low = self.hex4().map_err(|_| "bad \\u escape")?;
                                if !(0xDC00..0xE000).contains(&low) {
                                    return Err("bad \\u escape".into());
                                }
                                let pair = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
                                char::from_u32(pair).ok_or("bad \\u escape")?
                            } else if (0xDC00..0xE000).contains(&code) {
                                return Err("bad \\u escape".into());
                            } else {
                                char::from_u32(code).ok_or("bad \\u escape")?
                            };
                            out.extend_from_slice(c.encode_utf8(&mut [0; 4]).as_bytes());
                        }
                        _ => return Err(format!("bad escape at byte {}", self.at)),
                    }
                }
                _ => out.push(byte),
            }
        }
        String::from_utf8(out).map_err(|_| "a string is not UTF-8".to_string())
    }

    fn number(&mut self) -> Result<Value, String> {
        let start = self.at;
        while matches!(self.text.get(self.at), Some(b'0'..=b'9' | b'-' | b'+' | b'.' | b'e' | b'E'))
        {
            self.at += 1;
        }
        // The syntax of a JSON number (RFC 8259). Whole numbers also keep their exact value.
        let text = &self.text[start..self.at];
        let digits = |t: &[u8]| !t.is_empty() && t.iter().all(u8::is_ascii_digit);
        let (int, rest) = text.strip_prefix(b"-").unwrap_or(text).split_at(
            text.iter().position(|c| matches!(c, b'.' | b'e' | b'E')).unwrap_or(text.len())
                - usize::from(text.starts_with(b"-")),
        );
        let mut ok = digits(int) && (int == b"0" || int[0] != b'0');
        let mut rest = rest;
        if let Some(r) = rest.strip_prefix(b".") {
            let end = r.iter().position(|c| matches!(c, b'e' | b'E')).unwrap_or(r.len());
            ok &= digits(&r[..end]);
            rest = &r[end..];
        }
        if let Some(r) = rest.strip_prefix(b"e").or_else(|| rest.strip_prefix(b"E")) {
            ok &= digits(r.strip_prefix(b"-").or_else(|| r.strip_prefix(b"+")).unwrap_or(r));
        } else {
            ok &= rest.is_empty();
        }
        if !ok {
            return Err(format!("unexpected text at byte {start}"));
        }
        let whole = (text.len() == int.len() && int.len() <= 10)
            .then(|| int.iter().fold(0u64, |n, d| n * 10 + u64::from(d - b'0')))
            .filter(|&n| n <= 1 << 32);
        // Rust's float parse rounds correctly, so the value is the same on every target.
        let value = core::str::from_utf8(text)
            .ok()
            .and_then(|t| t.parse::<f64>().ok())
            .ok_or_else(|| format!("unexpected text at byte {start}"))?;
        Ok(Value::Number(whole, value))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_header() {
        let v = parse(br#" {"kind": "student", "config": {"vocab": 178, "x": [1, -2.5e3, true, null]}, "s": "a\"\u00e9"} "#).unwrap();
        assert_eq!(v.get("kind").and_then(Value::as_str), Some("student"));
        assert_eq!(
            v.get("config").and_then(|c| c.get("vocab")).and_then(Value::as_count),
            Some(178)
        );
        assert_eq!(v.get("s").and_then(Value::as_str), Some("a\"é"));
        let x = v.get("config").and_then(|c| c.get("x")).and_then(Value::as_array).unwrap();
        assert_eq!(x[0].as_count(), Some(1));
        assert_eq!(x[1].as_count(), None);
        assert_eq!(x[1].as_f64(), Some(-2500.0));
        assert_eq!(x[2].as_bool(), Some(true));
        assert_eq!(parse(b"0.1042").unwrap().as_f64(), Some(0.1042));
        assert_eq!(parse(b"600.0").unwrap().as_f64(), Some(600.0));
        for (text, count) in [
            ("0", Some(0)),
            ("4294967296", Some(1 << 32)),
            ("4294967297", None),
            ("1.0", None),
            ("1e2", None),
            ("-0", None),
            ("99999999999", None),
        ] {
            assert_eq!(parse(text.as_bytes()).unwrap().as_count(), count, "{text}");
        }
    }

    #[test]
    fn rejects_lone_surrogates_in_unicode_escapes() {
        for bad in [
            &b"\"\\ud800\""[..],
            b"\"\\udbff\"",
            b"\"\\ud800\\u0041\"",
            b"\"\\ud800\\ud800\"",
            b"\"\\ud800\\n\"",
            b"\"\\ud800x\"",
            b"\"\\udc00\"",
            b"\"\\udfff\"",
            b"\"x\\udc00y\"",
        ] {
            assert_eq!(
                parse(bad),
                Err("bad \\u escape".to_string()),
                "{:?}",
                core::str::from_utf8(bad)
            );
        }
        assert_eq!(parse(b"\"\\ud83d\\ude00\"").unwrap().as_str(), Some("\u{1f600}"));
        assert_eq!(parse(b"\"\\ud800\\udc00\"").unwrap().as_str(), Some("\u{10000}"));
        assert_eq!(parse(b"\"\\udbff\\udfff\"").unwrap().as_str(), Some("\u{10ffff}"));
        assert_eq!(parse(b"\"\\u00e9\\u0041\"").unwrap().as_str(), Some("éA"));
    }

    #[test]
    fn refuses_bad_text() {
        for bad in [
            &b""[..],
            b"{",
            b"{\"a\" 1}",
            b"[1,]",
            b"1 2",
            b"\"abc",
            b"tru",
            b"01",
            b"1.",
            b"-",
            b"1e",
            b".5",
            b"1-2",
            &[b'['; 100],
        ] {
            assert!(parse(bad).is_err(), "{:?}", core::str::from_utf8(bad));
        }
    }
}
