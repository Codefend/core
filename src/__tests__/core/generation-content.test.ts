import { describe, expect, it } from "vitest";

import { classifyFileContent } from "../../core/generation/content.js";

describe("Generation file content", () => {
  it.each(["assets/image.png", "assets/photo.JpEg", "font.WOFF2", "archive.zip", "document.pdf", "opaque.bin"])(
    "copies %s without decoding or replacing its bytes",
    (filePath) => {
      const bytes = Buffer.from([0x80, 0xff, 0x00, ...Buffer.from("m_total")]);
      const original = Buffer.from(bytes);
      expect(classifyFileContent(filePath, bytes)).toEqual({ kind: "binary" });
      expect(bytes).toEqual(original);
    },
  );

  it.each([Buffer.from("m_total"), Buffer.from([0xff, 0xfe, 0x6d, 0x00]), Buffer.alloc(0)])(
    "uses the binary extension before checking text encoding",
    (bytes) => {
      expect(classifyFileContent("image.PNG", bytes)).toEqual({ kind: "binary" });
    },
  );

  it.each([
    "source.cjs",
    "image.svg",
    "data.json",
    "data.xml",
    "index.html",
    "style.css",
    "source.map",
    "firmware.hex",
    "key.pem",
    "source.custom",
    "notes.dat",
    "script",
    "image.png.js",
    ".config",
  ])("processes %s as UTF-8 text", (filePath) => {
    const text = "m_total café";
    expect(classifyFileContent(filePath, Buffer.from(text))).toEqual({ kind: "text", text });
  });

  it.each(["", "\uFEFFm_total\r\n café 😀 \uFFFD\t\v\f\r\n"])(
    "preserves valid UTF-8, including empty files, BOMs, and line endings",
    (text) => {
      expect(classifyFileContent("source.txt", Buffer.from(text))).toEqual({ kind: "text", text });
    },
  );

  it.each([Buffer.from([0x80]), Buffer.from([0xc3, 0x28])])("rejects malformed UTF-8 text", (bytes) => {
    expect(classifyFileContent("source.custom", bytes)).toMatchObject({ kind: "unsupported" });
  });

  it("validates the whole file rather than only its beginning", () => {
    const bytes = Buffer.concat([Buffer.from("m_total\n".repeat(10000)), Buffer.from([0xc3, 0x28])]);
    expect(classifyFileContent("script", bytes)).toMatchObject({ kind: "unsupported" });
  });

  it.each([
    ["UTF-16", [0xff, 0xfe, 0x6d, 0x00]],
    ["UTF-16", [0xfe, 0xff, 0x00, 0x6d]],
    ["UTF-32", [0xff, 0xfe, 0x00, 0x00, 0x6d, 0x00, 0x00, 0x00]],
    ["UTF-32", [0x00, 0x00, 0xfe, 0xff, 0x00, 0x00, 0x00, 0x6d]],
  ] as const)("identifies unsupported %s text", (encoding, bytes) => {
    expect(classifyFileContent("source.txt", Buffer.from(bytes))).toMatchObject({
      kind: "unsupported",
      reason: expect.stringContaining(encoding),
    });
  });

  it.each([0x00, 0x01, 0x7f])("rejects unsupported control byte %s in text", (byte) => {
    const bytes = Buffer.concat([Buffer.from("m_total"), Buffer.from([byte])]);
    expect(classifyFileContent("source.txt", bytes)).toMatchObject({ kind: "unsupported" });
  });

  it("rejects non-text bytes under an unlisted extension", () => {
    expect(classifyFileContent("asset.unknown", Buffer.from([0x00, 0xff]))).toMatchObject({ kind: "unsupported" });
  });
});
