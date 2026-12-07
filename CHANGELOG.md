# Changelog

## 3.4.0 (Unreleased)

- Preserve recognized binary assets unchanged, transform UTF-8 source text while keeping its byte order mark, and stop with a clear error for unsupported encodings or unrecognized content.
- Warn when legacy `default`, `codeOnly`, `fileOnly`, or `Parser_A` parser selection will be removed in v4, with migration links and existing warning suppression; preserve v3 matching behavior.
- Validate generation paths before removing output, rejecting missing input and destructive destinations, including path aliases, with clear errors and a nonzero CLI exit status.
- Exclude the resolved output directory from source traversal, preventing recursive copying of generated output, including through directory links.
- Update development dependencies to resolve the reported `cross-spawn` and `minimatch` vulnerabilities.
