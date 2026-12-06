<p align="center">
 <img src="./public/img/logo.png">
</p>

# Codefend

[![Latest CI workflow status](https://img.shields.io/github/actions/workflow/status/Codefend/core/ci.yml)](https://github.com/Codefend/core/actions/workflows/ci.yml)
![NPM](https://img.shields.io/npm/dt/codefend)
[![npm unpacked size](https://img.shields.io/npm/unpacked-size/codefend)](https://www.npmjs.com/package/codefend)
![NPM](https://img.shields.io/node/v/codefend)
![NPM](https://img.shields.io/npm/l/codefend)

`Codefend` is a dynamic 🪩 CLI tool that obfuscates your source code, folders, and file names, compatible with any programming language or framework.
It delivers powerful obfuscation while ensuring performance maintained ⚡, so you benefit from enhanced security without compromising your application's speed or efficiency.
Additionally, Codefend offers plugins for [Webpack](https://www.npmjs.com/package/webpack-plugin-codefend), [Rollup](https://www.npmjs.com/package/rollup-plugin-codefend), [Vite](https://www.npmjs.com/package/vite-plugin-codefend), and [esbuild](https://www.npmjs.com/package/esbuild-plugin-codefend).

Beyond simple obfuscation, Codefend delivers advanced features, integrating smoothly with current uglifiers or minifiers. It employs a two-layer obfuscation 🪞 process, embedding hidden code within hidden code for irreversible source code protection.

## Naming conventions

Starting with **v3.3.0**, **`m_` is the recommended prefix** for words in source code and for file and folder names you want Codefend to obfuscate. The CLI can rename matching files and folders in the generated project.

**The Webpack, Rollup, Vite, and esbuild plugins do not currently support file or folder renaming.** When using a plugin, keep file and folder names unchanged and use `m_` only for names inside file contents. Changing path text without renaming the corresponding files can break imports and asset references.

The guides below explain how to adopt the convention in your project.

- [Code naming convention](https://codefend.github.io/docs/basic-usage/naming-conventions/code-naming-convention)
- [Folder and files naming convention](https://codefend.github.io/docs/basic-usage/naming-conventions/folders-files-naming-convention)

### Migrate an existing project with AI

The [AI migration guide](https://codefend.github.io/docs/basic-usage/naming-conventions/ai-assisted-migration) includes a **copyable prompt** to help your coding assistant adopt Codefend's naming conventions. It covers renaming internal variables, functions, and classes, updating references, preserving external interfaces, and testing the generated output.

Visit the [docs](https://codefend.github.io/docs/) for instructions, examples, and advanced settings.

## Installation

#### `Globally`

```bash
npm install -g codefend
codefend -i  //required only the first time, generates .codefendrc.json
codefend -o  //obfuscates your whole project inside a new directory: 'codefend-output'
```

#### `Dev dependency`

```bash
npm install -D codefend
```

#### `npx`

In case you want to execute it directly without installing it on your machine:

```bash
npx codefend -i  //required only the first time, generates .codefendrc.json
npx codefend -o  //obfuscates your whole project inside a new directory: 'codefend-output'
```

#### `Webpack`

If you're using Webpack, you can use [webpack-plugin-codefend](https://www.npmjs.com/package/webpack-plugin-codefend) instead of directly using the CLI, keeping in mind that not all features are propagated to the plugin and may take time to become available.

#### `Rollup`

If you're using Rollup, you can use [rollup-plugin-codefend](https://www.npmjs.com/package/rollup-plugin-codefend) instead of directly using the CLI, keeping in mind that not all features are propagated to the plugin and may take time to become available.

#### `Vite`

If you're using Vite, use [vite-plugin-codefend](https://www.npmjs.com/package/vite-plugin-codefend) to obfuscate production builds while keeping the development server and HMR unchanged. See the [Vite build guide](https://codefend.github.io/docs/examples/vite) for setup. The plugin exposes transformation and debug options; not all CLI features are available.

#### `esbuild`

For esbuild projects, [esbuild-plugin-codefend](https://www.npmjs.com/package/esbuild-plugin-codefend) transforms source files through esbuild's JavaScript build API. See the [esbuild build guide](https://codefend.github.io/docs/examples/esbuild) for installation, configuration, and an executable example.

## Commands

```shell
Usage: codefend [options]

Defend Your Code By All Means Necessary. 💪 😎

Options:
  -i, --init       Create the config file (.codefendrc.json)
  -o, --obfuscate  Obfuscate the project
  -c, --check      Check the config file for potential warnings/errors
  -v, --version    Output the version number
  -h, --help       Display help for command
```

## Basic Usage

### `Step 1`: Naming convention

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

### `Step 2`: Run the CLI

`navigate to the root of your project and run the following commands:`

```bash
codefend -i  //required only the first time, generates .codefendrc.json

```

For these examples, set `parser.name` to `startWithMAndUnderscore` in `.codefendrc.json` to select `m_` names.

```bash
codefend -o  //obfuscates your whole project inside a new directory: 'codefend-output'
```

For a more detailed explanation, please refer to the [obfuscation](https://codefend.github.io/docs/basic-usage/obfuscation) section of the docs.

### `Step 3`: install dependencies, build and deploy the obfuscated project

Please refer to the [build and deployment](https://codefend.github.io/docs/distribution/build-and-deployment) and [ troubleshooting](https://codefend.github.io/docs/distribution/troubleshooting) sections of the docs.

## Examples

See the [documentation examples](https://codefend.github.io/docs/examples/list) for language guides, source code, configuration, and expected output. For bundler integrations, follow the [Vite](https://codefend.github.io/docs/examples/vite), [esbuild](https://codefend.github.io/docs/examples/esbuild), [Rollup](https://codefend.github.io/docs/examples/rollup), or [Webpack](https://codefend.github.io/docs/examples/webpack) guide.

## Configuration

Please refer to the [configuration](https://codefend.github.io/docs/references/configuration) section of the docs.

## Migration guide

Please refer to the [migration guide](https://codefend.github.io/docs/migrations/codefend-v3) section of the docs.

## Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

Please make sure to update tests as appropriate.

## License

[MIT](./LICENSE.md)
