/* Decode Roblox binary models and places into the records used by analyze().
   Only properties shown in a report are read. Every length in the file is untrusted. */
(function (api, publish) {
  "use strict";
  const {assetRef} = api;
  const MAX_INSTANCES = 50000, MAX_DEPTH = 128;
  // Compressed chunks can claim any size. Bound the total memory of one import.
  const MAX_UNPACKED = 256 * 1024 * 1024;
  const damaged = detail => Error("Damaged or unsupported binary file (" + detail + ").");
  // Length-prefixed fields contain text, including a possible initial U+FEFF.
  const utf8 = new TextDecoder("utf-8", {ignoreBOM:true});

  function unlz4(input, size) {
    // One compressed byte adds at most 255 output bytes.
    if (size > input.length * 255) throw damaged("LZ4 size");
    const out = new Uint8Array(size);
    let i = 0, o = 0;
    function length(n) {
      if (n < 15) return n;
      let byte;
      do {
        if (i >= input.length) throw damaged("LZ4 length");
        byte = input[i++];
        n += byte;
      } while (byte === 255);
      return n;
    }
    while (i < input.length) {
      const token = input[i++];
      const literals = length(token >> 4);
      if (i + literals > input.length || o + literals > size) throw damaged("LZ4 literals");
      out.set(input.subarray(i, i + literals), o);
      i += literals;
      o += literals;
      if (i === input.length) break; // The last sequence has no match.
      if (i + 2 > input.length) throw damaged("LZ4 offset");
      const offset = input[i] | input[i+1] << 8;
      i += 2;
      const match = length(token & 15) + 4;
      if (!offset || offset > o || o + match > size) throw damaged("LZ4 match");
      copy(out, o, offset, match);
      o += match;
    }
    if (o !== size) throw damaged("LZ4 size");
    return out;
  }
  // Matches may overlap their own output, which repeats the last bytes.
  function copy(out, at, offset, length) {
    if (offset >= length) out.copyWithin(at, at - offset, at - offset + length);
    else for (const end = at + length; at < end; at++) out[at] = out[at - offset];
  }

  /* Zstandard, RFC 8878. Dictionaries are unsupported. The optional content
     checksum is not verified. */
  // Entropy streams are read from the last bit back to the first.
  class BackwardBits {
    constructor(bytes) {
      const last = bytes[bytes.length - 1];
      if (!last) throw damaged("Zstandard bitstream");
      this.bytes = bytes;
      this.left = bytes.length * 8 - Math.clz32(last) + 23; // Omit the end marker.
    }
    // Bits before the start of the stream count as zero. Callers check `left`.
    peek(count) {
      if (!count) return 0;
      const at = this.left - count, i = at >> 3, b = this.bytes;
      const word = (i < 0 ? 0 : b[i]) | (i < -1 ? 0 : b[i+1]) << 8 |
        (i < -2 ? 0 : b[i+2]) << 16 | (i < -3 ? 0 : b[i+3]) << 24;
      return word >>> (at & 7) & (1 << count) - 1;
    }
    read(count) {
      if (count > 16) {
        const high = this.read(count - 16);
        return high * 65536 + this.read(16);
      }
      const value = this.peek(count);
      this.left -= count;
      return value;
    }
  }
  function buildFSE(probabilities, accuracy) {
    const size = 1 << accuracy, next = [];
    const symbols = new Uint8Array(size), bits = new Uint8Array(size), base = new Uint16Array(size);
    let high = size;
    probabilities.forEach((p, s) => {
      if (p === -1) symbols[--high] = s;
      next[s] = Math.abs(p);
    });
    const step = (size >> 1) + (size >> 3) + 3;
    let at = 0;
    probabilities.forEach((p, s) => {
      for (let i = 0; i < p; i++) {
        symbols[at] = s;
        do at = (at + step) & (size - 1); while (at >= high);
      }
    });
    if (at) throw damaged("Zstandard table");
    for (let i = 0; i < size; i++) {
      const n = next[symbols[i]]++;
      bits[i] = accuracy - (31 - Math.clz32(n));
      base[i] = (n << bits[i]) - size;
    }
    return {accuracy, symbols, bits, base};
  }
  // Read normalized probabilities. Return the table and the bytes consumed.
  function readFSE(bytes, maxAccuracy, maxSymbols) {
    let at = 0;
    function read(count) {
      if (at + count > bytes.length * 8 + 7) throw damaged("Zstandard table");
      const i = at >> 3;
      const value = (bytes[i] | bytes[i+1] << 8 | bytes[i+2] << 16) >>> (at & 7) & (1 << count) - 1;
      at += count;
      return value;
    }
    const accuracy = read(4) + 5, probabilities = [];
    if (accuracy > maxAccuracy) throw damaged("Zstandard table");
    let left = 1 << accuracy;
    while (left > 0) {
      const width = 32 - Math.clz32(left + 1), threshold = (1 << width) - 1 - (left + 1);
      let value = read(width - 1);
      if (value >= threshold) {
        if (read(1)) value += 1 << width - 1;
        if (value >= 1 << width - 1) value -= threshold;
      }
      const p = value - 1;
      probabilities.push(p);
      left -= Math.abs(p);
      if (!p) {
        let repeat;
        do {
          repeat = read(2);
          for (let i = 0; i < repeat; i++) probabilities.push(0);
        } while (repeat === 3);
      }
      if (probabilities.length > maxSymbols) throw damaged("Zstandard table");
    }
    const used = (at + 7) >> 3;
    if (left < 0 || used > bytes.length) throw damaged("Zstandard table");
    return {table: buildFSE(probabilities, accuracy), used};
  }

  function readHuffman(bytes) {
    const header = bytes[0], weights = [];
    let used;
    if (header >= 128) {
      const count = header - 127;
      used = 1 + (count + 1 >> 1);
      if (used > bytes.length) throw damaged("Zstandard literals");
      for (let i = 0; i < count; i++)
        weights.push(i & 1 ? bytes[1 + (i >> 1)] & 15 : bytes[1 + (i >> 1)] >> 4);
    } else {
      used = 1 + header;
      if (!header || used > bytes.length) throw damaged("Zstandard literals");
      const data = bytes.subarray(1, used), {table, used: skip} = readFSE(data, 6, 256);
      const stream = new BackwardBits(data.subarray(skip));
      // Two interleaved states end when an update needs more bits than remain.
      const states = [stream.read(table.accuracy), stream.read(table.accuracy)];
      if (stream.left < 0) throw damaged("Zstandard literals");
      for (let turn = 0; ; turn ^= 1) {
        const state = states[turn];
        weights.push(table.symbols[state]);
        if (weights.length > 254) throw damaged("Zstandard literals");
        states[turn] = table.base[state] + stream.read(table.bits[state]);
        if (stream.left < 0) {
          weights.push(table.symbols[states[turn ^ 1]]);
          break;
        }
      }
    }
    const total = weights.reduce((sum, w) => sum + (w ? 1 << w - 1 : 0), 0);
    const bits = 32 - Math.clz32(total), rest = (1 << bits) - total;
    if (!total || bits > 11 || rest & rest - 1) throw damaged("Zstandard literals");
    weights.push(32 - Math.clz32(rest)); // The last weight is implied.
    const symbols = new Uint8Array(1 << bits), lengths = new Uint8Array(1 << bits);
    let at = 0;
    for (let w = 1; w <= bits; w++) weights.forEach((weight, s) => {
      if (weight !== w) return;
      const end = at + (1 << w - 1);
      symbols.fill(s, at, end);
      lengths.fill(bits + 1 - w, at, end);
      at = end;
    });
    return {table: {bits, symbols, lengths}, used};
  }
  function huffmanStream(table, bytes, out) {
    const stream = new BackwardBits(bytes), {bits, symbols, lengths} = table;
    for (let i = 0; i < out.length; i++) {
      const code = stream.peek(bits);
      out[i] = symbols[code];
      stream.left -= lengths[code];
      if (stream.left < 0) break;
    }
    if (stream.left) throw damaged("Zstandard literals");
  }
  function readLiterals(block, state) {
    const type = block[0] & 3, format = block[0] >> 2 & 3;
    const header = [0,1,2,3,4].reduce((sum, i) => sum + (block[i] || 0) * 2 ** (8*i), 0);
    let skip, size;
    if (type < 2) {
      skip = format === 1 ? 2 : format === 3 ? 3 : 1;
      size = Math.floor(header / (format & 1 ? 16 : 8)) % (format === 1 ? 4096 : format === 3 ? 1 << 20 : 32);
    } else {
      skip = [3,3,4,5][format];
      size = Math.floor(header / 16) % 2 ** [10,10,14,18][format];
    }
    if (size > 128 * 1024) throw damaged("Zstandard literals");
    if (type < 2) {
      const packed = type ? 1 : size;
      if (skip + packed > block.length) throw damaged("Zstandard literals");
      return {used: skip + packed, literals: type ? new Uint8Array(size).fill(block[skip]) :
        block.subarray(skip, skip + size)};
    }
    const width = [10,10,14,18][format];
    const used = skip + Math.floor(header / 2 ** (4 + width)) % 2 ** width;
    if (used > block.length) throw damaged("Zstandard literals");
    let data = block.subarray(skip, used);
    if (type === 2) {
      const tree = readHuffman(data);
      state.huffman = tree.table;
      data = data.subarray(tree.used);
    }
    if (!state.huffman) throw damaged("Zstandard literals");
    const literals = new Uint8Array(size);
    if (!format) huffmanStream(state.huffman, data, literals);
    else {
      const part = size + 3 >> 2;
      if (data.length < 6 || part * 3 > size) throw damaged("Zstandard literals");
      let at = 6;
      for (let i = 0; i < 4; i++) {
        const end = i < 3 ? at + (data[2*i] | data[2*i+1] << 8) : data.length;
        if (end > data.length) throw damaged("Zstandard literals");
        huffmanStream(state.huffman, data.subarray(at, end),
          literals.subarray(part * i, i < 3 ? part * (i+1) : size));
        at = end;
      }
    }
    return {used, literals};
  }

  const range = (length, start) => Array.from({length}, (_, i) => i + start);
  const powers = (from, to, add) => range(to - from + 1, from).map(n => 2 ** n + add);
  const literalLength = {accuracy: 9,
    base: [...range(16, 0), 16,18,20,22,24,28,32,40,48, ...powers(6, 16, 0)],
    extra: [...Array(16).fill(0), 1,1,1,1,2,2,3,3,4, ...range(11, 6)],
    preset: buildFSE([4,3,2,2,2,2,2,2,2,2,2,2,2,1,1,1,2,2,2,2,2,2,2,2,2,3,2,1,1,1,1,1,-1,-1,-1,-1], 6)};
  const matchLength = {accuracy: 9,
    base: [...range(32, 3), 35,37,39,41,43,47,51,59,67,83,99, ...powers(7, 16, 3)],
    extra: [...Array(32).fill(0), 1,1,1,1,2,2,3,3,4,4,5, ...range(10, 7)],
    preset: buildFSE([1,4,3,2,2,2,2,2,2,...Array(37).fill(1),-1,-1,-1,-1,-1,-1,-1], 6)};
  const offsets = {accuracy: 8, base: powers(0, 31, 0), extra: range(32, 0),
    preset: buildFSE([1,1,1,1,1,1,2,2,2,...Array(15).fill(1),-1,-1,-1,-1,-1], 5)};

  function readBlock(block, out, at, state) {
    if (!block.length) throw damaged("Zstandard block");
    const {used, literals} = readLiterals(block, state);
    let i = used, taken = 0;
    const flush = count => {
      if (taken + count > literals.length || at + count > out.length) throw damaged("Zstandard sequence");
      out.set(literals.subarray(taken, taken + count), at);
      taken += count;
      at += count;
    };
    if (i >= block.length) throw damaged("Zstandard block");
    let count = block[i++];
    if (count === 255) { count = (block[i] | block[i+1] << 8) + 0x7f00; i += 2; }
    else if (count > 127) count = (count - 128 << 8) + block[i++];
    if (count) {
      if (i >= block.length) throw damaged("Zstandard block");
      const modes = block[i++];
      const tables = [literalLength, offsets, matchLength].map((kind, n) => {
        const mode = modes >> 6 - 2*n & 3;
        if (mode === 0) state.tables[n] = kind.preset;
        if (mode === 1) {
          if (!(block[i] < kind.base.length)) throw damaged("Zstandard table");
          state.tables[n] = {accuracy: 0, symbols: [block[i++]], bits: [0], base: [0]};
        }
        if (mode === 2) {
          const result = readFSE(block.subarray(i), kind.accuracy, kind.base.length);
          state.tables[n] = result.table;
          i += result.used;
        }
        if (!state.tables[n]) throw damaged("Zstandard table");
        return state.tables[n];
      });
      const stream = new BackwardBits(block.subarray(i));
      const [ll, of, ml] = tables, recent = state.recent;
      let l = stream.read(ll.accuracy), o = stream.read(of.accuracy), m = stream.read(ml.accuracy);
      for (let n = 0; n < count; n++) {
        const code = [ll.symbols[l], of.symbols[o], ml.symbols[m]];
        let offset = offsets.base[code[1]] + stream.read(code[1]);
        const match = matchLength.base[code[2]] + stream.read(matchLength.extra[code[2]]);
        const run = literalLength.base[code[0]] + stream.read(literalLength.extra[code[0]]);
        if (offset > 3) {
          offset -= 3;
          recent.unshift(offset);
          recent.pop();
        } else {
          const slot = offset - (run ? 1 : 0);
          offset = slot === 3 ? recent[0] - 1 : recent[slot];
          if (slot) {
            recent.splice(Math.min(slot, 2), 1);
            recent.unshift(offset);
          }
        }
        if (n < count - 1) {
          l = ll.base[l] + stream.read(ll.bits[l]);
          m = ml.base[m] + stream.read(ml.bits[m]);
          o = of.base[o] + stream.read(of.bits[o]);
        }
        if (stream.left < 0) throw damaged("Zstandard sequence");
        flush(run);
        if (offset < 1 || offset > at || at + match > out.length) throw damaged("Zstandard match");
        copy(out, at, offset, match);
        at += match;
      }
      if (stream.left) throw damaged("Zstandard sequence");
    }
    flush(literals.length - taken);
    return at;
  }
  function unzstd(input, size) {
    const flags = input[4];
    if (flags & 8) throw damaged("Zstandard header");
    const single = flags >> 5 & 1, dictionary = [0,1,2,4][flags & 3];
    let i = 5 + (single ? 0 : 1);
    for (let n = 0; n < dictionary; n++)
      if (input[i++]) throw damaged("Zstandard dictionary");
    i += [single,2,4,8][flags >> 6];
    const out = new Uint8Array(size);
    const state = {huffman: null, tables: [], recent: [1,4,8]};
    for (let at = 0, last = 0; !last;) {
      if (i + 3 > input.length) throw damaged("Zstandard block");
      const header = input[i] | input[i+1] << 8 | input[i+2] << 16;
      i += 3;
      last = header & 1;
      const type = header >> 1 & 3, length = header >> 3, packed = type === 1 ? 1 : length;
      if (type === 3 || i + packed > input.length) throw damaged("Zstandard block");
      if (type < 2) {
        if (at + length > size) throw damaged("Zstandard size");
        if (type) out.fill(input[i], at, at + length);
        else out.set(input.subarray(i, i + length), at);
        at += length;
      } else at = readBlock(input.subarray(i, i + packed), out, at, state);
      i += packed;
      if (last && at !== size) throw damaged("Zstandard size");
    }
    return out;
  }

  // Sequential little-endian reads. Arrays store byte 0 of every value first,
  // then byte 1, and so on, most significant byte first.
  class Reader {
    constructor(bytes) {
      this.bytes = bytes;
      this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      this.at = 0;
    }
    take(count) {
      if (!(count <= this.bytes.length - this.at)) throw damaged("unexpected end");
      this.at += count;
      return this.at - count;
    }
    u8() { return this.bytes[this.take(1)]; }
    u32() { return this.view.getUint32(this.take(4), true); }
    f32() { return this.view.getFloat32(this.take(4), true); }
    blob() {
      const start = this.take(this.u32());
      return this.bytes.subarray(start, this.at);
    }
    // Match the line endings an XML parser produces.
    text() { return utf8.decode(this.blob()).replace(/\r\n?/g, "\n"); }
    words(count) {
      const start = this.take(count * 4), b = this.bytes;
      return Array.from({length: count}, (_, i) => (b[start+i] << 24 | b[start+count+i] << 16 |
        b[start+2*count+i] << 8 | b[start+3*count+i]) >>> 0);
    }
    integers(count) { return this.words(count).map(n => n >>> 1 ^ -(n & 1)); }
    referents(count) {
      let id = 0;
      return this.integers(count).map(step => id = id + step | 0);
    }
    // The sign is stored in the lowest bit.
    floats(count) {
      const view = new DataView(new ArrayBuffer(4));
      return this.words(count).map(n => {
        view.setUint32(0, n >>> 1 | n << 31);
        return view.getFloat32(0);
      });
    }
    vectors(count) {
      const [x, y, z] = [this.floats(count), this.floats(count), this.floats(count)];
      return x.map((n, i) => [n, y[i], z[i]]);
    }
  }

  const finite = values => values.every(Number.isFinite) ? values : null;
  // Axis-aligned rotations use one byte: the directions of the first two columns.
  function basicRotation(id) {
    const axis = n => [0,1,2].map(i => i === n % 3 ? (n < 3 ? 1 : -1) : 0);
    const first = Math.floor((id - 1) / 6), second = (id - 1) % 6;
    if (id < 1 || first > 5 || first % 3 === second % 3) return null;
    const a = axis(first), b = axis(second);
    const c = [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
    return [0,1,2].flatMap(i => [a[i], b[i], c[i]]).map(n => n || 0);
  }

  function readProperty(data, {objects, seen}) {
    const key = data.text(), type = data.u8(), count = objects.length;
    const field = key === "size" ? "Size" : key;
    if (seen.has(field)) throw Error("Duplicate property. Re-export the model.");
    seen.add(field);
    const each = (values, use) => objects.forEach((obj, i) => use(obj, values[i]));
    const reference = (obj, text, property = key) => {
      const ref = assetRef(text, property);
      if (ref) obj.assets.push(ref);
    };
    if (type === 0x01) {
      for (const obj of objects) {
        if (key === "Name") obj.name = data.text();
        else if (key === "Source") obj.source = data.text();
        else {
          const value = data.blob();
          // assetRef counts UTF-16 code units. Each can need up to three
          // UTF-8 bytes. Still skip decoding large binary data such as meshes.
          if (value.length <= 3 * 8192) reference(obj, utf8.decode(value));
        }
      }
    } else if (type === 0x02 && ["Anchored", "Disabled", "Enabled"].includes(key)) {
      for (const obj of objects) {
        const value = data.u8() !== 0;
        if (key === "Anchored") obj.anchored = value;
        else if (value === (key === "Disabled")) obj.disabled = true;
      }
    } else if (type === 0x0e && (key === "size" || key === "Size")) {
      each(data.vectors(count), (obj, value) => { obj.size = finite(value); });
    } else if (type === 0x10 && key === "CFrame") {
      for (const obj of objects) {
        const id = data.u8();
        obj.rotation = id ? basicRotation(id) : finite(Array.from({length: 9}, () => data.f32()));
      }
      each(data.vectors(count), (obj, value) => { obj.position = finite(value); });
    } else if (type === 0x13) {
      each(data.referents(count), (obj, id) => { obj.refs[key] = id === -1 ? "null" : String(id); });
    } else if (type === 0x20) {
      for (const obj of objects) {
        reference(obj, data.text(), key + ".Family");
        data.take(3); // Weight and style.
        data.blob(); // Cached face.
      }
    } else if (type === 0x22) {
      const kinds = data.integers(count), uris = data.u32();
      if (uris !== kinds.filter(kind => kind === 1).length) throw damaged("content");
      each(kinds, (obj, kind) => { if (kind === 1) reference(obj, data.text()); });
    }
  }

  const signature = [0x3c,0x72,0x6f,0x62,0x6c,0x6f,0x78,0x21,0x89,0xff,0x0d,0x0a,0x1a,0x0a,0,0];
  // XML exports start with "<roblox " instead. The file extension is irrelevant.
  const isBinary = bytes => signature.slice(0, 8).every((n, i) => bytes[i] === n);
  function decode(bytes) {
    if (!signature.every((n, i) => bytes[i] === n)) throw damaged("header");
    const file = new Reader(bytes), objects = new Map(), types = new Map();
    file.take(32);
    let links, unpacked = 0;
    for (let name; name !== "END\0";) {
      const start = file.take(4);
      name = String.fromCharCode(...bytes.subarray(start, start + 4));
      const packed = file.u32(), size = file.u32();
      file.take(4);
      const from = file.take(packed || size), data = bytes.subarray(from, file.at);
      if (!["INST", "PROP", "PRNT"].includes(name)) continue;
      unpacked += size;
      if (unpacked > MAX_UNPACKED) throw Error("File expands beyond 256 MiB.");
      const chunk = new Reader(!packed ? data :
        [0x28,0xb5,0x2f,0xfd].every((n, i) => data[i] === n) ? unzstd(data, size) : unlz4(data, size));
      if (name === "INST") {
        const id = chunk.u32(), type = chunk.text();
        chunk.u8(); // Marks services, which are ordinary instances here.
        const count = chunk.u32();
        if (count + objects.size > MAX_INSTANCES) throw Error("Limit of 50,000 instances exceeded.");
        if (types.has(id) || !type) throw damaged("class table");
        types.set(id, {seen: new Set(), objects: chunk.referents(count).map(ref => {
          if (objects.has(ref)) throw damaged("repeated referent");
          const obj = {parent: -1, type, id: String(ref), name: type,
            refs: Object.create(null), assets: []};
          objects.set(ref, obj);
          return obj;
        })});
      } else if (name === "PROP") {
        const group = types.get(chunk.u32());
        if (!group) throw damaged("class table");
        readProperty(chunk, group);
      } else {
        if (links || chunk.u8() !== 0) throw damaged("hierarchy");
        const count = chunk.u32();
        if (count !== objects.size) throw damaged("hierarchy");
        const children = chunk.referents(count), parents = chunk.referents(count);
        links = children.map((child, i) => [child, parents[i]]);
      }
    }
    return arrange(objects, links);
  }
  // The analyzer expects parents before children, with siblings in file order.
  function arrange(objects, links) {
    if (!objects.size) throw Error("This export contains no instances.");
    const children = new Map([[-1, []]]), records = [];
    for (const ref of objects.keys()) children.set(ref, []);
    for (const [child, parent] of links || []) {
      if (!objects.has(child) || !children.has(parent)) throw damaged("hierarchy");
      children.get(parent).push(child);
    }
    const pending = children.get(-1).map(ref => [ref, -1, 1]).reverse();
    while (pending.length) {
      const [ref, parent, depth] = pending.pop();
      if (depth > MAX_DEPTH) throw Error("Limit of 128 levels exceeded.");
      const obj = objects.get(ref);
      // A second visit means the hierarchy lists a child twice.
      if (!objects.delete(ref)) throw damaged("hierarchy");
      obj.parent = parent;
      const index = records.push(obj) - 1;
      for (const child of children.get(ref).reverse()) pending.push([child, index, depth + 1]);
    }
    if (objects.size) throw damaged("hierarchy");
    return records;
  }
  Object.assign(publish, {decode, isBinary, unlz4, unzstd});
})(typeof module === "object" ? require("./analyze.js").RigTrace : globalThis.RigTrace,
  typeof module === "object" ? module.exports : globalThis.RigTrace);
