import { describe, expect, it } from "vitest";

import { classifyFileContent } from "../../core/generation/content.js";

// cspell:ignore cafebabf feedface feedfacf cffaedfe ustar icns ttcf

// Complete small files with the marked token in PNG metadata, ZIP contents, and a font name table.
// cspell:disable
const markedAssets: [string, string][] = [
  [
    "PNG",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAD3RFWHRDb21tZW50AG1fYXNzZXTcsmOOAAAAC0lEQVR4nGNg+A8AAQIBAEK+vGgAAAAASUVORK5CYII=",
  ],
  [
    "ZIP",
    "UEsDBBQAAAAAAAAAAAA45VhOBwAAAAcAAAALAAAAbV9hc3NldC50eHRtX2Fzc2V0UEsBAhQAFAAAAAAAAAAAADjlWE4HAAAABwAAAAsAAAAAAAAAAAAAAAAAAAAAAG1fYXNzZXQudHh0UEsFBgAAAAABAAEAOQAAADAAAAAAAA==",
  ],
  [
    "TrueType",
    [
      "AAEAAAAJAIAAAwAQY21hcAABARMAAACcAAABEmdseWYAAAAAAAABsAAAAAxoZWFkXxNA5QAAAbwA",
      "AAA2aGhlYQMiAyIAAAH0AAAAJGhtdHgB9AAAAAACGAAAAARsb2NhAAAABgAAAhwAAAAEbWF4cAAC",
      "AAEAAAIgAAAAIG5hbWXVhuDNAAACQAAAABlwb3N0AAMAAAAAAlwAAAAgAAAAAQABAAAAAAAMAAAB",
      "BgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAABAACBgH3M",
      "Xw889QAAA+gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAIAAAAAAAAAAQAAAyD/OAAAAfQA",
      "AAH0AAAAAQAAAAAAAAAAAAAAAAAAAAEB9AAAAAAABgABAAAAAQAAAAAAAAAAAAEAAAAAAAAAAAAA",
      "AAAAAAAAAAAAAQASAAEAAAAAAAEABwAAbV9hc3NldAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "AAAAAAAAAAAA",
    ].join(""),
  ],
];
// cspell:enable

const binaryHeaders: [string, string][] = [
  ["PNG", "89504e470d0a1a0a"],
  ["JPEG", "ffd8ff"],
  ["little endian TIFF", "49492a00"],
  ["big endian TIFF", "4d4d002a"],
  ["icon", "00000100"],
  ["cursor", "00000200"],
  ["TrueType", "00010000"],
  ["ZIP local file", "504b0304"],
  ["ZIP empty archive", "504b0506"],
  ["ZIP data descriptor", "504b0708"],
  ["GZIP", "1f8b08"],
  ["7-Zip", "377abcaf271c"],
  ["RAR version 4", "526172211a0700"],
  ["RAR version 5", "526172211a070100"],
  ["XZ", "fd377a585a00"],
  ["WebAssembly", "0061736d"],
  ["ELF", "7f454c46"],
  ["Java class or universal Mach-O", "cafebabe"],
  ["64 bit universal Mach-O", "cafebabf"],
  ["big endian Mach-O", "feedface"],
  ["big endian 64 bit Mach-O", "feedfacf"],
  ["little endian Mach-O", "cefaedfe"],
  ["little endian 64 bit Mach-O", "cffaedfe"],
  ["SQLite", "53514c69746520666f726d6174203300"],
];

// These are bounded format headers, including the fields that distinguish them from source identifiers.
const structuredBinaryHeaders: [string, string][] = [
  ["PDF", "255044462d312e370a"],
  ["GIF87a", "47494638376101000100800000000000ffffff2c00000000010001000002024401003b"],
  ["GIF89a", "47494638396101000100800000000000ffffff2c00000000010001000002024401003b"],
  ["Apple icon", "69636e7300000008"],
  ["WOFF", "774f4646000100000000002c00010000" + "00".repeat(28)],
  ["WOFF2", "774f4632000100000000003000010000" + "00".repeat(32)],
  ["OpenType", "4f54544f00010010000000006e616d65000000000000001c0000000400000000"],
  [
    "TrueType collection",
    "747463660001000000000001000000100001000000010010000000006e616d65000000000000002c0000000400000000",
  ],
  ["Ogg", "4f6767530002" + "00".repeat(20) + "0101ff"],
  ["FLAC", "664c614380000022" + "00".repeat(34)],
  ["BZIP2 smallest block", "425a6831314159265359" + "00".repeat(8)],
  ["BZIP2 empty largest block stream", "425a6839177245385090" + "00".repeat(4)],
];

const identifierPrefixes = [
  "fLaC",
  "OTTO",
  "icns",
  "wOFF",
  "wOF2",
  "ttcf",
  "OggS",
  "GIF87a",
  "GIF89a",
  ...Array.from({ length: 9 }, (_value, index) => `BZh${index + 1}`),
  "RIFF",
  "WAVE",
];

const sourceWithBinaryMarkers: [string, string][] = [
  [
    "TAR marker inside a long JavaScript comment",
    "const m_total = 2;\n/*".padEnd(257, " ") + "ustar m_total" + " ".repeat(300) + "*/\nconsole.log(m_total);\n",
  ],
  ...["GIF87a", "GIF89a"].flatMap((prefix): [string, string][] =>
    ["!", ",", ";"].map((marker): [string, string] => [
      `${prefix} Python comment ending with ${marker}`,
      `${prefix} = 1; #${marker}\nm_total = 2\nprint(m_total)\n`,
    ]),
  ),
  ["GIF87a JavaScript with empty statements", "GIF87a=m_foo;;"],
  ["GIF89a JavaScript with empty statements", "GIF89a=m_foo;;"],
  ["BZIP2 block marker in JavaScript", "BZh11AY&SY;\nconst m_total = 2;\nconsole.log(m_total);\n"],
  ["BZIP2 marker followed by a UTF-8 comment", "BZh11AY&SY;//\u0100abc\nconst m_total = 2;\nconsole.log(m_total);\n"],
];

describe("Generation file content classification", () => {
  it.each([
    "",
    "const m_total = 2;\n",
    'm_name = "\u00e9 \u03bb \u0639 \u4e2d \u{1f642}";\n',
    "#!/usr/bin/env node\nconsole.log(m_total);\n",
    "# m_heading\n\nm_body\n",
    "\t\n\v\f\r m_value\r\n",
    "\ufeffconst m_value = 1;\r\n",
    "\ufeff",
    'm_value = "\ufffd";\n',
  ])("preserves supported UTF-8 text exactly: %j", (text) => {
    expect(classifyFileContent(Buffer.from(text, "utf8"))).toEqual({ kind: "text", text });
  });

  it.each(identifierPrefixes)("keeps Python source beginning with identifier %s as text", (prefix) => {
    const text = `${prefix} = 1\nm_total = 2\nprint(m_total)\n`;
    expect(classifyFileContent(Buffer.from(text))).toEqual({ kind: "text", text });
  });

  it.each(identifierPrefixes)("rejects an invalid UTF-8 tail after Python identifier %s", (prefix) => {
    const text = `${prefix} = 1\nm_total = 2\nprint(m_total)\n`;
    const bytes = Buffer.concat([Buffer.from(text), Buffer.from([0xff])]);
    expect(classifyFileContent(bytes)).toMatchObject({
      kind: "unsupported",
      reason: expect.stringContaining("not valid UTF-8"),
    });
  });

  it.each(sourceWithBinaryMarkers)("keeps source containing a binary-like marker as text: %s", (_description, text) => {
    expect(classifyFileContent(Buffer.from(text))).toEqual({ kind: "text", text });
  });

  it.each(sourceWithBinaryMarkers)("rejects an invalid UTF-8 tail after source with %s", (_description, text) => {
    expect(classifyFileContent(Buffer.concat([Buffer.from(text), Buffer.from([0xff])]))).toMatchObject({
      kind: "unsupported",
      reason: expect.stringContaining("not valid UTF-8"),
    });
  });

  it.each(markedAssets)("recognizes a complete %s asset containing a marked token", (_format, base64) => {
    const bytes = Buffer.from(base64, "base64");
    expect(bytes.includes(Buffer.from("m_asset"))).toBe(true);
    expect(classifyFileContent(bytes)).toEqual({ kind: "binary" });
  });

  it.each(binaryHeaders)("recognizes the %s header before decoding the payload", (_format, header) => {
    const bytes = Buffer.concat([Buffer.from(header, "hex"), Buffer.from(" m_asset "), Buffer.from([0xff, 0x00])]);
    expect(classifyFileContent(bytes)).toEqual({ kind: "binary" });
  });

  it.each(structuredBinaryHeaders)("recognizes a bounded %s header", (_format, hex) => {
    expect(classifyFileContent(Buffer.from(hex, "hex"))).toEqual({ kind: "binary" });
  });

  it("rejects a legacy randomized BZIP2 candidate as unsupported", () => {
    const bytes = Buffer.from("425a68313141592653590000000080000000ff", "hex");
    expect(classifyFileContent(bytes)).toMatchObject({ kind: "unsupported" });
  });

  it.each(["WEBP", "WAVE", "AVI "])("recognizes the RIFF %s subtype", (subtype) => {
    const bytes = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from(subtype + " m_asset")]);
    bytes.writeUInt32LE(bytes.length - 8, 4);
    expect(classifyFileContent(bytes)).toEqual({ kind: "binary" });
  });

  it.each([0x00, 0x20])("recognizes a TAR header with terminator %i at its defined offset", (terminator) => {
    const bytes = Buffer.alloc(512);
    bytes.write("m_asset", 0);
    bytes.write("ustar", 257);
    bytes[262] = terminator;
    bytes.fill(0x20, 148, 156);
    const checksum = bytes.reduce((sum, byte) => sum + byte, 0);
    bytes.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148);
    expect(classifyFileContent(bytes)).toEqual({ kind: "binary" });
  });

  it("recognizes an MP4 file type box after its size", () => {
    const bytes = Buffer.from("000000106674797069736f6d6d5f6173736574", "hex");
    expect(classifyFileContent(bytes)).toEqual({ kind: "binary" });
  });

  it.each([
    ["RIFF with an unknown subtype", "52494646200000004e4f50456d5f6173736574"],
    ["MP4 with a box smaller than its header", "000000076674797069736f6d"],
    ["MP4 with a box larger than its file", "000010006674797069736f6d"],
  ])("rejects an unknown binary candidate: %s", (_description, hex) => {
    expect(classifyFileContent(Buffer.from(hex, "hex"))).toMatchObject({ kind: "unsupported" });
  });

  it.each([
    "BM m_asset = 1;",
    "PK m_asset = 1;",
    "GIF89 m_asset = 1;",
    "%PDF m_asset = 1;",
    "wOF m_asset = 1;",
    "BZh0 m_asset = 1;",
    "BZha m_asset = 1;",
    "RIFF m_asset = 1;",
    "Ogg m_asset = 1;",
    "ustar m_asset = 1;",
  ])("keeps ordinary text with a weak or incomplete binary prefix: %s", (text) => {
    expect(classifyFileContent(Buffer.from(text))).toEqual({ kind: "text", text });
  });

  it.each([
    ["little endian", "fffe00006d0000005f000000"],
    ["big endian", "0000feff0000006d0000005f"],
  ])("reports %s UTF-32 before considering UTF-16 or binary headers", (_order, hex) => {
    expect(classifyFileContent(Buffer.from(hex, "hex"))).toMatchObject({
      kind: "unsupported",
      reason: expect.stringContaining("UTF-32"),
    });
  });

  it.each([
    ["little endian", "fffe6d005f0061007300730065007400"],
    ["big endian", "feff006d005f00610073007300650074"],
  ])("rejects %s UTF-16 with a byte order mark", (_order, hex) => {
    expect(classifyFileContent(Buffer.from(hex, "hex"))).toMatchObject({
      kind: "unsupported",
      reason: expect.stringContaining("UTF-16"),
    });
  });

  it.each([
    ["UTF-16 little endian", "6d005f0061007300730065007400"],
    ["UTF-16 big endian", "006d005f00610073007300650074"],
    ["UTF-32 little endian", "6d0000005f0000006100000073000000730000006500000074000000"],
    ["UTF-32 big endian", "0000006d0000005f0000006100000073000000730000006500000074"],
  ])("rejects unmarked %s content without assuming it is a binary asset", (_encoding, hex) => {
    expect(classifyFileContent(Buffer.from(hex, "hex"))).toMatchObject({ kind: "unsupported" });
  });

  it.each([
    ["isolated continuation byte", "80"],
    ["overlong character", "c0af"],
    ["surrogate code point", "eda080"],
    ["code point beyond Unicode", "f4908080"],
    ["truncated character", "e282"],
    ["invalid continuation byte", "e228a1"],
    ["unknown high bytes", "f5ff80"],
  ])("rejects malformed UTF-8 instead of replacing bytes: %s", (_description, hex) => {
    expect(classifyFileContent(Buffer.concat([Buffer.from("m_asset "), Buffer.from(hex, "hex")]))).toMatchObject({
      kind: "unsupported",
      reason: expect.stringContaining("not valid UTF-8"),
    });
  });

  it("validates UTF-8 through the end of a long file", () => {
    const bytes = Buffer.concat([Buffer.from("m_value = 1;\n".repeat(8192)), Buffer.from([0xe2, 0x82])]);
    expect(classifyFileContent(bytes)).toMatchObject({ kind: "unsupported" });
  });

  it.each([...Array(0x20).keys()].filter((byte) => byte < 0x09 || byte > 0x0d).concat(0x7f))(
    "rejects control byte %i in otherwise valid UTF-8 without assuming it is binary",
    (byte) => {
      const bytes = Buffer.concat([Buffer.from("m_asset "), Buffer.from([byte])]);
      expect(classifyFileContent(bytes)).toMatchObject({
        kind: "unsupported",
        reason: expect.stringContaining("control bytes"),
      });
    },
  );

  it("checks control bytes through the end of a long file", () => {
    const bytes = Buffer.concat([Buffer.from("m_value = 1;\n".repeat(8192)), Buffer.from([0])]);
    expect(classifyFileContent(bytes)).toMatchObject({ kind: "unsupported" });
  });
});
