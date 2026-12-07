// Check identifying fields as well as printable signatures: ordinary source code
// can begin with identifiers such as fLaC, OTTO, or GIF89a.
// cspell:ignore cafebabf feedface feedfacf cffaedfe ttcf ustar ftyp
const binaryHeaders = [
  "89504e470d0a1a0a", // PNG
  "ffd8ff", // JPEG
  "49492a00", // TIFF
  "4d4d002a",
  "00000100", // Icon
  "00000200", // Cursor
  "00010000", // TrueType
  "504b0304", // ZIP
  "504b0506",
  "504b0708",
  "1f8b08", // GZIP
  "377abcaf271c", // 7-Zip
  "526172211a0700", // RAR
  "526172211a070100",
  "fd377a585a00", // XZ
  "0061736d", // WebAssembly
  "7f454c46", // ELF
  "cafebabe", // Java class and executable headers
  "cafebabf",
  "feedface",
  "feedfacf",
  "cefaedfe",
  "cffaedfe",
  "53514c69746520666f726d6174203300", // SQLite
].map((hex) => Buffer.from(hex, "hex"));

function hasHeader(bytes: Buffer, header: string, offset = 0): boolean {
  return bytes.length >= offset + header.length && bytes.toString("latin1", offset, offset + header.length) === header;
}

function isFont(bytes: Buffer, offset: number): boolean {
  if (bytes.length - offset < 12) return false;
  const flavor = bytes.readUInt32BE(offset);
  if (flavor !== 0x00010000 && flavor !== 0x4f54544f) return false;
  const tables = bytes.readUInt16BE(offset + 4);
  const directoryEnd = offset + 12 + tables * 16;
  if (tables === 0 || directoryEnd > bytes.length) return false;
  const selector = Math.floor(Math.log2(tables));
  const searchRange = 16 * 2 ** selector;
  if (
    bytes.readUInt16BE(offset + 6) !== searchRange ||
    bytes.readUInt16BE(offset + 8) !== selector ||
    bytes.readUInt16BE(offset + 10) !== tables * 16 - searchRange
  ) {
    return false;
  }
  for (let index = offset + 12; index < directoryEnd; index += 16) {
    const start = bytes.readUInt32BE(index + 8);
    const length = bytes.readUInt32BE(index + 12);
    if (start < directoryEnd || start > bytes.length || length > bytes.length - start) return false;
  }
  return true;
}

function isWebFont(bytes: Buffer): boolean {
  const version2 = hasHeader(bytes, "wOF2");
  if ((!version2 && !hasHeader(bytes, "wOFF")) || bytes.length < (version2 ? 48 : 44)) return false;
  const flavor = bytes.readUInt32BE(4);
  return (
    (flavor === 0x00010000 || flavor === 0x4f54544f || (version2 && flavor === 0x74746366)) &&
    bytes.readUInt32BE(8) === bytes.length &&
    bytes.readUInt16BE(12) > 0 &&
    bytes.readUInt16BE(14) === 0
  );
}

function isFontCollection(bytes: Buffer): boolean {
  if (!hasHeader(bytes, "ttcf") || bytes.length < 12) return false;
  const version = bytes.readUInt32BE(4);
  if (version !== 0x00010000 && version !== 0x00020000) return false;
  const fonts = bytes.readUInt32BE(8);
  const directoryEnd = 12 + fonts * 4 + (version === 0x00020000 ? 12 : 0);
  if (fonts === 0 || directoryEnd > bytes.length) return false;
  for (let index = 0; index < fonts; index++) {
    const offset = bytes.readUInt32BE(12 + index * 4);
    if (offset < directoryEnd || bytes.length - offset < 12) return false;
    const flavor = bytes.readUInt32BE(offset);
    const tables = bytes.readUInt16BE(offset + 4);
    if (flavor !== 0x00010000 && flavor !== 0x4f54544f) return false;
    if (tables === 0 || offset + 12 + tables * 16 > bytes.length) return false;
  }
  return true;
}

function isGif(bytes: Buffer): boolean {
  if ((!hasHeader(bytes, "GIF87a") && !hasHeader(bytes, "GIF89a")) || bytes.length < 14) return false;
  if (bytes.readUInt16LE(6) === 0 || bytes.readUInt16LE(8) === 0) return false;
  const colorTableSize = bytes[10] & 0x80 ? 3 * 2 ** ((bytes[10] & 7) + 1) : 0;
  const block = 13 + colorTableSize;
  if (bytes[block] === 0x21) {
    const label = bytes[block + 1];
    const size = bytes[block + 2];
    const end = block + 3 + size;
    if (end >= bytes.length) return false;
    if (label === 0xf9) return size === 4 && bytes[end] === 0;
    if (label === 0xff) return size === 11;
    if (label === 0x01) return size === 12;
    return label === 0xfe;
  }
  if (bytes[block] !== 0x2c || bytes.length - block < 12) return false;
  if (bytes.readUInt16LE(block + 5) === 0 || bytes.readUInt16LE(block + 7) === 0) return false;
  const localTableSize = bytes[block + 9] & 0x80 ? 3 * 2 ** ((bytes[block + 9] & 7) + 1) : 0;
  const imageData = block + 10 + localTableSize;
  return (
    bytes[imageData] >= 2 &&
    bytes[imageData] <= 8 &&
    bytes[imageData + 1] > 0 &&
    imageData + 2 + bytes[imageData + 1] < bytes.length
  );
}

function isBzip(bytes: Buffer): boolean {
  if (!hasHeader(bytes, "BZh") || bytes[3] < 0x31 || bytes[3] > 0x39) return false;
  if (hasHeader(bytes, "\x17rE8P\x90", 4)) return bytes.length >= 14;
  if (!hasHeader(bytes, "1AY&SY", 4) || bytes.length < 18) return false;
  // Legacy randomized blocks can resemble UTF-8 source; leave those unsupported.
  if (bytes[14] & 0x80) return false;
  // One flag bit precedes the initial block's 24-bit pointer.
  const pointer = ((bytes[14] & 0x7f) << 17) | (bytes[15] << 9) | (bytes[16] << 1) | (bytes[17] >>> 7);
  return pointer < (bytes[3] - 0x30) * 100000;
}

function isTar(bytes: Buffer): boolean {
  if (bytes.length < 512 || !["ustar\0", "ustar "].some((header) => hasHeader(bytes, header, 257))) return false;
  const checksum = bytes.toString("latin1", 148, 156).replace(/^[\0 ]+|[\0 ]+$/g, "");
  if (!/^[0-7]+$/.test(checksum)) return false;
  let unsignedSum = 0;
  let signedSum = 0;
  for (let index = 0; index < 512; index++) {
    const byte = index >= 148 && index < 156 ? 0x20 : bytes[index];
    unsignedSum += byte;
    signedSum += byte > 0x7f ? byte - 0x100 : byte;
  }
  const expected = Number.parseInt(checksum, 8);
  return expected === unsignedSum || expected === signedSum;
}

function isOgg(bytes: Buffer): boolean {
  if (!hasHeader(bytes, "OggS") || bytes.length < 27 || bytes[4] !== 0 || (bytes[5] & ~7) !== 0) return false;
  const segments = bytes[26];
  let pageSize = 27 + segments;
  if (pageSize > bytes.length) return false;
  for (let index = 0; index < segments; index++) pageSize += bytes[27 + index];
  return pageSize <= bytes.length;
}

export function isRecognizedBinary(bytes: Buffer): boolean {
  if (binaryHeaders.some((header) => bytes.subarray(0, header.length).equals(header))) return true;
  if (isWebFont(bytes) || (hasHeader(bytes, "OTTO") && isFont(bytes, 0)) || isFontCollection(bytes)) return true;
  if (isGif(bytes) || isOgg(bytes)) return true;
  if (hasHeader(bytes, "icns") && bytes.length >= 8 && bytes.readUInt32BE(4) === bytes.length) return true;
  if (hasHeader(bytes, "fLaC") && bytes.length >= 42 && (bytes[4] & 0x7f) === 0 && bytes.readUIntBE(5, 3) === 34) {
    return true;
  }
  if (
    hasHeader(bytes, "%PDF-") &&
    bytes.length >= 9 &&
    bytes[5] >= 0x30 &&
    bytes[5] <= 0x39 &&
    bytes[6] === 0x2e &&
    bytes[7] >= 0x30 &&
    bytes[7] <= 0x39 &&
    (bytes[8] === 0x0a || bytes[8] === 0x0d)
  ) {
    return true;
  }
  if (hasHeader(bytes, "RIFF") && bytes.length >= 12) {
    const size = bytes.readUInt32LE(4);
    if (size >= 4 && size + 8 <= bytes.length && ["WEBP", "WAVE", "AVI "].some((type) => hasHeader(bytes, type, 8))) {
      return true;
    }
  }
  if (isBzip(bytes) || isTar(bytes)) return true;
  return (
    bytes.length >= 12 &&
    bytes.readUInt32BE(0) >= 8 &&
    bytes.readUInt32BE(0) <= bytes.length &&
    hasHeader(bytes, "ftyp", 4)
  );
}
