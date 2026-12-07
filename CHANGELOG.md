# Changelog

## 3.4.0 (Unreleased)

- Warn when legacy `default`, `codeOnly`, `fileOnly`, or `Parser_A` parser selection will be removed in v4, with migration links and existing warning suppression; preserve v3 matching behavior.
- Validate generation paths before removing output, rejecting missing input and destructive destinations, including path aliases, with clear errors and a nonzero CLI exit status.
- Exclude the resolved output directory from source traversal, preventing recursive copying of generated output, including through directory links.
- Update development dependencies to resolve the reported `cross-spawn` and `minimatch` vulnerabilities.
- Generate new CLI configurations with `startWithMAndUnderscore` for `m_` names; keep existing configurations and omitted-parser behavior unchanged.
