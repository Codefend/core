import { TextDecoder } from "node:util";

import { isRecognizedBinary } from "./binary.js";

export type IGenerationFileContent =
  { kind: "text"; text: string } | { kind: "binary" } | { kind: "unsupported"; reason: string };

function hasByteOrderMark(bytes: Buffer, mark: Buffer): boolean {
  return bytes.subarray(0, mark.length).equals(mark);
}

export function classifyFileContent(bytes: Buffer): IGenerationFileContent {
  // Check the longer marks first: UTF-32LE begins with the UTF-16LE mark.
  if (
    hasByteOrderMark(bytes, Buffer.from([0xff, 0xfe, 0x00, 0x00])) ||
    hasByteOrderMark(bytes, Buffer.from([0x00, 0x00, 0xfe, 0xff]))
  ) {
    return { kind: "unsupported", reason: "UTF-32 text is not supported" };
  }
  if (hasByteOrderMark(bytes, Buffer.from([0xff, 0xfe])) || hasByteOrderMark(bytes, Buffer.from([0xfe, 0xff]))) {
    return { kind: "unsupported", reason: "UTF-16 text is not supported" };
  }
  if (isRecognizedBinary(bytes)) return { kind: "binary" };

  if (bytes.some((byte) => (byte < 0x20 && (byte < 0x09 || byte > 0x0d)) || byte === 0x7f)) {
    return { kind: "unsupported", reason: "unrecognized content contains control bytes" };
  }

  try {
    // Retain the UTF-8 byte order mark and reject invalid bytes anywhere in the file.
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return { kind: "text", text };
  } catch {
    return { kind: "unsupported", reason: "unrecognized content is not valid UTF-8" };
  }
}
