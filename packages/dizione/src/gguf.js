// Lines 1 to 71 of js/tiny-voca.js of tiny-voca (see NOTICE): the GGUF reader.
export function readGGUF(buffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), decoder = new TextDecoder();
  let at = 0;
  const u32 = () => (at += 4, view.getUint32(at - 4, true));
  const u64 = () => (at += 8, Number(view.getBigUint64(at - 8, true)));
  const string = () => { const size = u64(); at += size; return decoder.decode(bytes.subarray(at - size, at)); };
  const numbers = { 0: [1, "getUint8"], 1: [1, "getInt8"], 2: [2, "getUint16"], 3: [2, "getInt16"], 4: [4, "getUint32"],
                    5: [4, "getInt32"], 6: [4, "getFloat32"], 7: [1, "getUint8"], 10: [8, "getBigUint64"],
                    11: [8, "getBigInt64"], 12: [8, "getFloat64"] };
  const value = (type) => {
    if (type === 8) return string();
    if (type === 9) {
      const inner = u32(), count = u64();
      if (inner < 2) { at += count; return bytes.subarray(at - count, at); }
      return Array.from({ length: count }, () => value(inner));
    }
    const [size, read] = numbers[type];
    at += size;
    return Number(view[read](at - size, true));
  };

  if (u32() !== 0x46554747) throw new Error("not a GGUF file");
  u32();
  const tensorCount = u64(), keyCount = u64(), meta = {}, list = [], keysStart = at;
  const keys = {};
  for (let i = 0; i < keyCount; i++) {
    const from = at, key = string();
    meta[key] = value(u32());
    keys[key] = bytes.subarray(from, at);
  }
  for (let i = 0; i < tensorCount; i++) {
    const name = string(), shape = Array.from({ length: u32() }, u64).reverse();
    list.push({ name, shape, type: u32(), offset: u64() });
  }
  const align = meta["general.alignment"] || 32, start = Math.ceil(at / align) * align;
  const tensors = {};
  for (const { name, shape, type, offset } of list) {
    tensors[name] = { shape, type, data: unpack(buffer, start + offset, type, shape.reduce((a, b) => a * b, 1)) };
  }
  const files = {}, names = meta["audiocpp.embedded_files.names"] || [], offsets = meta["audiocpp.embedded_files.offsets"];
  names.forEach((name, i) => { files[name] = meta["audiocpp.embedded_files.data"].subarray(offsets[i], offsets[i + 1]); });
  return { meta, tensors, files, keys };
}

function unpack(buffer, start, type, count) {
  if (type === 0) return new Float32Array(buffer, start, count);
  const view = new DataView(buffer, start), out = new Float32Array(count);
  if (type === 1) {
    for (let i = 0; i < count; i++) out[i] = half(view.getUint16(2 * i, true));
  } else if (type === 8) {
    for (let i = 0; i < count; i++) {
      const block = (i >> 5) * 34;
      out[i] = half(view.getUint16(block, true)) * view.getInt8(block + 2 + (i & 31));
    }
  } else if (type === 2) {
    for (let i = 0; i < count; i++) {
      const block = (i >> 5) * 18, byte = view.getUint8(block + 2 + (i & 15));
      out[i] = half(view.getUint16(block, true)) * (((i & 16) ? byte >> 4 : byte & 15) - 8);
    }
  } else {
    throw new Error(`tensor type ${type} is not supported`);
  }
  return out;
}

function half(bits) {
  const exponent = (bits >> 10) & 31, fraction = bits & 1023, sign = bits >> 15 ? -1 : 1;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}
