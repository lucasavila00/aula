//! The model file of the tests.

/// The file of a model whose output is the input: the letter `a` to `z` gives itself in its first slot, and the
/// other characters give themselves too. The symbols with a stress mark, which say what a vowel is,
/// are never an output. The blocks change nothing, `readings` is the list of pronunciations, and
/// `known` is the filter of the known words.
pub fn letters(readings: &str, known: &[u8]) -> Vec<u8> {
    const CHANNELS: usize = 192;
    let characters = " \"',-.?abcdefghijklmnopqrstuvwxyzé—…";
    let count = characters.chars().count();
    let stressed = ["ˈa", "ˈe", "ˈi", "ˈo", "ˈu"];
    let symbols: Vec<String> =
        characters.chars().map(String::from).chain(stressed.map(String::from)).collect();
    // The first channels are the characters, and the channel after them is "not the first slot".
    let mut embedding = vec![0f32; (count + 1) * CHANNELS];
    let mut slots = vec![0f32; 16 * CHANNELS];
    let mut out = vec![0f32; (symbols.len() + 1) * CHANNELS];
    let mut bias = vec![0f32; symbols.len() + 1];
    bias[count + 1..].fill(-100.0);
    for n in 1..=count {
        embedding[n * CHANNELS + n] = 1.0;
        out[n * CHANNELS + n] = 1.0;
    }
    for slot in 1..16 {
        slots[slot * CHANNELS + count + 1] = 4.0;
    }
    out[count + 1] = 4.0;
    let mut tensors: Vec<(String, Vec<usize>, Vec<f32>)> = vec![
        ("characters.weight".into(), vec![count + 1, CHANNELS], embedding),
        ("slots.weight".into(), vec![16, CHANNELS], slots),
        ("out.weight".into(), vec![symbols.len() + 1, CHANNELS], out),
        ("out.bias".into(), vec![symbols.len() + 1], bias),
    ];
    let (c, f, kernel) = (CHANNELS, 8, 5);
    for part in ["encoder", "decoder"] {
        let block = format!("{part}.blocks.0");
        for (name, shape) in [
            (format!("{block}.norm1.weight"), vec![c]),
            (format!("{block}.norm1.bias"), vec![c]),
            (format!("{block}.attention.qkv.weight"), vec![3 * c, c]),
            (format!("{block}.attention.qkv.bias"), vec![3 * c]),
            (format!("{block}.attention.out.weight"), vec![c, c]),
            (format!("{block}.attention.out.bias"), vec![c]),
            (format!("{block}.norm2.weight"), vec![c]),
            (format!("{block}.norm2.bias"), vec![c]),
            (format!("{block}.depthwise.weight"), vec![c, 1, kernel]),
            (format!("{block}.depthwise.bias"), vec![c]),
            (format!("{block}.expand.weight"), vec![f, c]),
            (format!("{block}.expand.bias"), vec![f]),
            (format!("{block}.project.weight"), vec![c, f]),
            (format!("{block}.project.bias"), vec![c]),
            (format!("{part}.norm.weight"), vec![c]),
            (format!("{part}.norm.bias"), vec![c]),
        ] {
            let size = shape.iter().product();
            let value = if name.ends_with("norm.weight") { 1.0 } else { 0.0 };
            tensors.push((name, shape, vec![value; size]));
        }
    }
    let config = serde_json::json!({
        "characters": characters, "channels": c, "heads": 4,
        "symbols": symbols, "feedforward": f, "kernel": kernel, "layers": 1, "slot_layers": 1, "dropout": 0.1,
    });
    let mut header = serde_json::Map::new();
    header.insert(
        "__metadata__".into(),
        serde_json::json!({ "config": config.to_string(), "readings": readings }),
    );
    let mut data = Vec::new();
    for (name, shape, values) in tensors {
        let start = data.len();
        data.extend(values.iter().flat_map(|v| v.to_le_bytes()));
        header.insert(
            name,
            serde_json::json!({ "dtype": "F32", "shape": shape, "data_offsets": [start, data.len()] }),
        );
    }
    let start = data.len();
    data.extend(known);
    header.insert(
        "known".into(),
        serde_json::json!({ "dtype": "U8", "shape": [known.len()], "data_offsets": [start, data.len()] }),
    );
    let header = serde_json::Value::Object(header).to_string();
    let mut file = (header.len() as u64).to_le_bytes().to_vec();
    file.extend(header.as_bytes());
    file.extend(data);
    file
}
