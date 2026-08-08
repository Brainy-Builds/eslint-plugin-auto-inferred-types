/**
 * @fileoverview Integration tests for the `eslint-plugin-auto-inferred-types`
 * plugin object.
 *
 * Mirrors ESLint's own lower-level `Linter` integration patterns (see
 * `./_source-eslint/tests/lib/linter/linter.js`): the plugin is loaded from
 * the built distributable, wired inline into a flat config, and exercised via
 * `Linter#verifyAndFix` so the full plugin shape - `meta`, `configs`,
 * `rules`, and the `typedef` rule's autofix - is validated end to end.
 */

import assert from "node:assert/strict";
import {
	readFileSync,
} from "node:fs";

import * as parser from "@typescript-eslint/parser";
import {
	Linter,
} from "eslint";

import plugin, {
	configs,
	rules,
} from "../../../dist/index.js";

const FIXTURE_FILENAME = "tests/fixtures/inline.ts";
const FIXTURE_TSCONFIG = "./tests/fixtures/tsconfig.json";
const AUTOIMPORT_FIXTURE_FILENAME = "tests/fixtures/test-autoimport-untyped.ts";
const VALUE_COLLISION_FIXTURE_FILENAME = "tests/fixtures/test-value-collision.ts";
const TOP_IMPORT_FIXTURE_FILENAME = "tests/fixtures/test-top-import.ts";
const PLUGIN_NAMESPACE = "auto-inferred-types";
const RULE_CONFIG_KEY = "auto-inferred-types/typedef";

describe("plugin integration", () => {
	it("exposes meta, configs, and rules", () => {
		assert.ok(plugin.meta);
		assert.ok(plugin.configs);
		assert.ok(plugin.rules);
		assert.ok(plugin.rules.typedef);
		assert.ok(plugin.configs.recommended);
		assert.ok(plugin.configs["flat/recommended"]);
	});

	it("configs.recommended is a flat config object with plugins and rules", () => {
		assert.ok(configs.recommended.plugins);
		assert.ok(configs.recommended.rules);
		assert.ok(configs.recommended.rules[RULE_CONFIG_KEY]);
		assert.strictEqual(
			configs["flat/recommended"],
			configs.recommended,
		);
	});

	it("rules.typedef is a rule module with create and meta", () => {
		assert.strictEqual(typeof rules.typedef, "object");
		assert.strictEqual(typeof rules.typedef.create, "function");
		assert.ok(rules.typedef.meta);
	});

	it("reports and fixes missing type annotations via Linter", () => {
		const linter = new Linter({ configType: "flat" });
		const code = "const x = \"a\";";
		const config = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						variableDeclaration: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const result = linter.verifyAndFix(
			code,
			config,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			result.output,
			"const x: string = \"a\";",
		);
		assert.strictEqual(
			result.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(result.messages)}`,
		);
	});

	it("auto-import: inserts type imports and annotates through the full plugin pipeline", () => {
		const linter = new Linter({ configType: "flat" });
		const code = readFileSync(
			AUTOIMPORT_FIXTURE_FILENAME,
			"utf8",
		);
		const config = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						variableDeclaration: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const result = linter.verifyAndFix(
			code,
			config,
			AUTOIMPORT_FIXTURE_FILENAME,
		);

		const expectedOutput = [
			"import { getArticles } from \"./services/the-lab-fetch\";",
			"import type { PaginatedDocs } from \"@test-types/payload\";",
			"import type { Article } from \"@/payload-types\";",
			"",
			"export function processArticles() {",
			"\tconst result: PaginatedDocs<Article> = getArticles();",
			"\treturn result;",
			"}",
			"",
		].join("\n");

		assert.strictEqual(
			result.output,
			expectedOutput,
		);
		assert.strictEqual(
			result.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(result.messages)}`,
		);
	});

	it("value import collision: a name already imported as a value is not re-imported", () => {
		const linter = new Linter({ configType: "flat" });
		const code = readFileSync(
			VALUE_COLLISION_FIXTURE_FILENAME,
			"utf8",
		);
		const config = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						variableDeclaration: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const result = linter.verifyAndFix(
			code,
			config,
			VALUE_COLLISION_FIXTURE_FILENAME,
		);

		const expectedOutput = [
			"import { Article } from \"./payload-types\";",
			"",
			"export function makeArticle(): Article {",
			"\treturn { id: 1, title: \"t\", slug: \"s\" };",
			"}",
			"",
			"export function consume() {",
			"\tconst item: Article = makeArticle();",
			"\treturn item;",
			"}",
			"",
		].join("\n");

		assert.strictEqual(
			result.output,
			expectedOutput,
		);
		assert.strictEqual(
			result.output.includes("import type { Article }"),
			false,
			`expected no duplicate type import, got ${JSON.stringify(result.output)}`,
		);
		assert.strictEqual(
			result.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(result.messages)}`,
		);
	});

	it("multiple declarations in one statement: each binding is annotated independently", () => {
		const linter = new Linter({ configType: "flat" });
		const config = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						variableDeclaration: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const resultConst = linter.verifyAndFix(
			"const a = 1, b = \"x\", c = true;",
			config,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			resultConst.output,
			"const a: number = 1, b: string = \"x\", c: boolean = true;",
		);
		assert.strictEqual(
			resultConst.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(resultConst.messages)}`,
		);

		const resultLet = linter.verifyAndFix(
			"let a = 1, b = \"x\";",
			config,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			resultLet.output,
			"let a: number = 1, b: string = \"x\";",
		);
		assert.strictEqual(
			resultLet.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(resultLet.messages)}`,
		);
	});

	it("import insertion at top of file when no imports exist", () => {
		const linter = new Linter({ configType: "flat" });
		const code = readFileSync(
			TOP_IMPORT_FIXTURE_FILENAME,
			"utf8",
		);
		const config = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						variableDeclaration: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const result = linter.verifyAndFix(
			code,
			config,
			TOP_IMPORT_FIXTURE_FILENAME,
		);

		const expectedOutput = [
			"import type { GlobalArticle } from \"@test-types/global-types\";",
			"",
			"export function make() {",
			"\tconst item: GlobalArticle = createGlobalArticle();",
			"\treturn item;",
			"}",
			"",
			"function createGlobalArticle(): GlobalArticle {",
			"\treturn { id: 1, title: \"t\", slug: \"s\" };",
			"}",
			"",
		].join("\n");

		assert.strictEqual(
			result.output,
			expectedOutput,
		);
		assert.strictEqual(
			result.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(result.messages)}`,
		);
	});

	it("primitive widening and null skip via the full plugin pipeline", () => {
		const linter = new Linter({ configType: "flat" });
		const config = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						variableDeclaration: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const resultNumber = linter.verifyAndFix(
			"const n = 42;",
			config,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			resultNumber.output,
			"const n: number = 42;",
		);
		assert.strictEqual(
			resultNumber.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(resultNumber.messages)}`,
		);

		const resultNull = linter.verifyAndFix(
			"let n = null;",
			config,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			resultNull.output,
			"let n = null;",
		);
		assert.strictEqual(
			resultNull.messages.length,
			0,
			`expected the null binding to be unreported, got ${JSON.stringify(resultNull.messages)}`,
		);

		const resultString = linter.verifyAndFix(
			"const s = \"hi\";",
			config,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			resultString.output,
			"const s: string = \"hi\";",
		);
		assert.strictEqual(
			resultString.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(resultString.messages)}`,
		);
	});

	it("parameter and property options through Linter", () => {
		const linter = new Linter({ configType: "flat" });

		const parameterConfig = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						parameter: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const resultParameter = linter.verifyAndFix(
			"function f(a = 1) {}",
			parameterConfig,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			resultParameter.output,
			"function f(a: number = 1) {}",
		);
		assert.strictEqual(
			resultParameter.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(resultParameter.messages)}`,
		);

		const memberConfig = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						memberVariableDeclaration: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const resultMember = linter.verifyAndFix(
			"class C { x = 1; }",
			memberConfig,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			resultMember.output,
			"class C { x: number = 1; }",
		);
		assert.strictEqual(
			resultMember.messages.length,
			0,
			`expected no remaining messages, got ${JSON.stringify(resultMember.messages)}`,
		);
	});

	it("reports only the bare parameter when a rest parameter is present", () => {
		const linter = new Linter({ configType: "flat" });
		const code = "function f(a, ...rest) {}";
		const config = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						variableDeclaration: false,
						parameter: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const result = linter.verifyAndFix(
			code,
			config,
			FIXTURE_FILENAME,
		);

		assert.strictEqual(
			result.messages.length,
			1,
			`expected only the bare parameter report, got ${JSON.stringify(result.messages)}`,
		);
		assert.strictEqual(
			result.output,
			"function f(a, ...rest) {}",
		);
	});

	it("dogfooding: as-const literals that forced disable comments are not reported", () => {
		const linter = new Linter({ configType: "flat" });
		const config = {
			files: [
				"**/*.ts",
			],
			plugins: {
				[PLUGIN_NAMESPACE]: plugin,
			},
			rules: {
				[RULE_CONFIG_KEY]: [
					"error",
					{
						variableDeclaration: true,
						memberVariableDeclaration: true,
						arrayDestructuring: true,
						objectDestructuring: true,
					},
				],
			},
			languageOptions: {
				parser,
				parserOptions: {
					project: FIXTURE_TSCONFIG,
				},
			},
		};

		const snippets = [
			"export const RULE_TYPE_SUGGESTION = \"suggestion\" as const;",
			"export const RULE_FIXABLE_CODE = \"code\" as const;",
			"export const RULE_LEVEL_ERROR = \"error\" as const;",
			"export const OPTION_KEYS = {\n\tArrayDestructuring: \"arrayDestructuring\",\n} as const;",
			"const [a, b] = [1, 2] as const;",
		];

		for (
			let snippetIndex = 0;
			snippetIndex < snippets.length;
			snippetIndex++
		) {
			const snippet = snippets[snippetIndex];
			const result = linter.verifyAndFix(
				snippet,
				config,
				FIXTURE_FILENAME,
			);

			assert.strictEqual(
				result.messages.length,
				0,
				`expected no messages for snippet ${snippetIndex}, got ${JSON.stringify(result.messages)}`,
			);
			assert.strictEqual(
				result.output,
				snippet,
				`expected ${JSON.stringify(snippet)} to be untouched, got ${JSON.stringify(result.output)}`,
			);
		}
	});
});
