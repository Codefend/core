<p align="center">
 <img src="./public/img/logo.png">
</p>

# Codefend

[![Latest CI workflow status](https://img.shields.io/github/actions/workflow/status/Codefend/core/ci.yml)](https://github.com/Codefend/core/actions/workflows/ci.yml)
![NPM](https://img.shields.io/npm/dt/codefend)
[![npm unpacked size](https://img.shields.io/npm/unpacked-size/codefend)](https://www.npmjs.com/package/codefend)
![NPM](https://img.shields.io/node/v/codefend)
![NPM](https://img.shields.io/npm/l/codefend)

## Protect Any Source Code

**Make your code harder to read. Add a layer of obfuscation.**

Mark the internal variables, functions, classes, and properties you want to rename with `m_`. With the matching preset selected, Codefend replaces matching marked names and their references consistently across processed files, subject to your transformation and ignore settings. Keep readable originals and generate an obfuscated copy for distribution.

Codefend works on source text, so you can use it with Python, JavaScript, C++, or any other language where you can mark internal names. The same approach applies to Vue, React, Angular, and other frameworks. Keep names required by libraries, frameworks, and public interfaces unchanged, and test the generated build.

**Beyond ordinary JavaScript minification:** Codefend can rename marked object properties, HTML/CSS selectors, and JSON/XML field names that a typical minifier setup leaves unchanged. Some minifiers also offer [property mangling](https://esbuild.github.io/api/#mangle-props); Codefend lets you choose names to transform consistently across different source types.

## Where Codefend helps

| Use case | What you can do |
| --- | --- |
| [Source delivered to others](https://codefend.github.io/docs/examples/python) | Rename internal symbols in source you distribute, such as Python scripts, PHP/Lua code, or [Arduino sketches](https://codefend.github.io/docs/examples/arduino). |
| [HTML, CSS, and JavaScript together](https://codefend.github.io/docs/examples/html-css) | Keep selected class names, IDs, and their references consistent across files. |
| [JSON/XML fields shared between systems](https://codefend.github.io/docs/examples/shared-data) | Use one versioned static mapping for owned fields shared by apps, services, games, or devices. |
| [Two layers of obfuscation](https://codefend.github.io/docs/advanced-usage/multi-layer-obfuscation) | Rename selected names with Codefend, then run a minifier with name mangling or another obfuscator on the already-obfuscated output. Test the result of both stages. |

Obfuscation makes names less descriptive; it does not encrypt code or protect embedded secrets. Preserve public interfaces and verify the generated program before distributing it.

## Naming conventions

Starting with **v3.3.0**, **`m_` is the recommended prefix** for words in source code and for file and folder names you want Codefend to obfuscate. The CLI can rename matching files and folders in the generated project.

The `startWithMAndUnderscore` preset selects `m_` followed by an ASCII letter and then letters or digits, such as `m_total` or `m_retryCount`. Additional underscores, as in `m_total_amount`, are not selected. Mark names whose references you control and update their references together.

**The Webpack, Rollup, Vite, and esbuild plugins do not currently support file or folder renaming.** When using a plugin, keep file and folder names unchanged and use `m_` only for names inside file contents. Changing path text without renaming the corresponding files can break imports and asset references.

The guides below explain how to adopt the convention in your project.

- [Code naming convention](https://codefend.github.io/docs/basic-usage/naming-conventions/code-naming-convention)
- [Folder and files naming convention](https://codefend.github.io/docs/basic-usage/naming-conventions/folders-files-naming-convention)

### Migrate an existing project with AI

The [AI migration guide](https://codefend.github.io/docs/basic-usage/naming-conventions/ai-assisted-migration) includes a **copyable prompt** to help your coding assistant adopt Codefend's naming conventions. It covers renaming internal variables, functions, and classes, updating references, preserving external interfaces, and testing the generated output.

Visit the [docs](https://codefend.github.io/docs/) for instructions, examples, and advanced settings.

## Installation

Use Node.js 18 or later on the computer running Codefend, even when your source is written in another language.

Install it in your project and create the configuration once:

```bash
npm install --save-dev codefend
npx codefend --init
```

From v3.4.0, `--init` selects `startWithMAndUnderscore` for `m_` names. With v3.3.x, select it yourself in `.codefendrc.json`. Point `generation.inputDir` at your source and `generation.outputDir` at a dedicated generated directory. The [configuration guide](https://codefend.github.io/docs/basic-usage/generating-configuration) provides a complete example.

Mark your internal names with `m_`, as shown in [Basic Usage](#basic-usage), then check the configuration and generate the output:

```bash
npx codefend --check
npx codefend --obfuscate
```

The CLI copies files with common binary extensions, such as `.png`, `.jpg`, `.pdf`, `.zip`, `.woff`, and `.bin`, unchanged. Extension matching ignores case. Other files, including custom extensions and files without an extension, are obfuscated as UTF-8 text. Files with unsupported encodings or control bytes are copied unchanged, with a warning for each file explaining why it was not obfuscated. Generation continues. File and folder names can still be renamed; references inside these copied files stay unchanged.

Build and test the generated copy before distribution; see the [build and deployment guide](https://codefend.github.io/docs/distribution/build-and-deployment) for the full workflow.

For projects without an npm setup, you can install the CLI globally with `npm install --global codefend` and use `codefend` in place of `npx codefend` above.

### Build tool plugins

Add Codefend to an existing build using the plugin for your tool. Each guide includes its configuration and supported workflow.

| Build tool | Package | Setup guide |
| --- | --- | --- |
| Vite | [vite-plugin-codefend](https://www.npmjs.com/package/vite-plugin-codefend) | [Vite guide](https://codefend.github.io/docs/examples/vite) |
| esbuild | [esbuild-plugin-codefend](https://www.npmjs.com/package/esbuild-plugin-codefend) | [esbuild guide](https://codefend.github.io/docs/examples/esbuild) |
| Rollup | [rollup-plugin-codefend](https://www.npmjs.com/package/rollup-plugin-codefend) | [Rollup guide](https://codefend.github.io/docs/examples/rollup) |
| Webpack | [webpack-plugin-codefend](https://www.npmjs.com/package/webpack-plugin-codefend) | [Webpack guide](https://codefend.github.io/docs/examples/webpack) |

Plugins transform file contents; keep file and folder names unchanged. Their options and build hooks differ, so follow the guide for your selected tool.

## Commands

```shell
Usage: codefend [options]

Protect Any Source Code.

Options:
  -i, --init       Create the config file (.codefendrc.json)
  -c, --check      Check the config file for potential warnings/errors
  -o, --obfuscate  Obfuscate the project
  -v, --version    Output the version number
  -h, --help       Display help for command
```

## Basic Usage

### JavaScript

Prefix the application-owned names you want to obfuscate with `m_`, including classes, methods, parameters, and local variables.

```js
class m_Calculator {
  m_sum(m_a, m_b) {
    const m_results = m_a + m_b;
    return m_results;
  }
}

const m_calculator = new m_Calculator();
console.log(m_calculator.m_sum(2, 3)); // 5

//>>>>>>==== Will Become ======<<<<<<

class Ox0 {
  Ox1(Ox2, Ox3) {
    const Ox4 = Ox2 + Ox3;
    return Ox4;
  }
}

const Ox5 = new Ox0();
console.log(Ox5.Ox1(2, 3)); // 5
```

### HTML and CSS

The same prefix keeps references consistent across HTML and CSS:

```html
<html>
  <head>
    <style>
      .m_red {
        color: red;
      }
    </style>
  </head>
  <body>
    <div class="m_red">m_secret</div>
    <div class="m_red">Hello World</div>
  </body>
</html>

<!-- Will Become -->

<html>
  <head>
    <style>
      .Ox0 {
        color: red;
      }
    </style>
  </head>
  <body>
    <div class="Ox0">Ox1</div>
    <div class="Ox0">Hello World</div>
  </body>
</html>
```

These previews use a fresh mapping for each example. Exact generated names can vary with your project. Follow the [CLI workflow](#installation) above to generate your files, then build and test the output. See [troubleshooting](https://codefend.github.io/docs/distribution/troubleshooting) if the result differs from the original.

## Examples

See the [documentation examples](https://codefend.github.io/docs/examples/list) for language guides, source code, configuration, and expected output. For bundler integrations, follow the [Vite](https://codefend.github.io/docs/examples/vite), [esbuild](https://codefend.github.io/docs/examples/esbuild), [Rollup](https://codefend.github.io/docs/examples/rollup), or [Webpack](https://codefend.github.io/docs/examples/webpack) guide.

## Configuration

Please refer to the [configuration](https://codefend.github.io/docs/references/configuration) section of the docs.

## Migration guide

Please refer to the [migration guide](https://codefend.github.io/docs/migrations/codefend-v3) section of the docs.

## Changelog

See the [changelog](https://codefend.github.io/docs/changelog/core).

## Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

Please make sure to update tests as appropriate.

## License

[MIT](./LICENSE.md)
