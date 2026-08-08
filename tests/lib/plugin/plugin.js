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
