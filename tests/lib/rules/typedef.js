/**
 * @fileoverview Mocha + RuleTester tests for the `typedef` rule.
 *
 * Mirrors ESLint's one-file-per-rule convention (see
 * `./_source-eslint/tests/lib/rules/semi.js`). The rule is loaded from the
 * built distributable (`../../../dist/index.js`) so the tests validate the
 * artifact consumers actually load. The `test` npm script runs `npm run
 * build` before Mocha to keep `dist/` fresh.
 *
 * Every case is type-aware: the constructor-level `languageOptions` wires
 * `@typescript-eslint/parser` and points `parserOptions.project` at the
 * fixtures `tsconfig.json`. Inline `code` strings reuse
 * `tests/fixtures/inline.ts` as their `filename` so the parser's project
 * includes them (the fixtures tsconfig globs all .ts files).
 */

import { readFileSync } from "node:fs";

import * as parser from "@typescript-eslint/parser";
import { RuleTester } from "eslint";
import sinon from "sinon";

import { rules } from "../../../dist/index.js";

const typedefRule = rules.typedef;

const FIXTURE_PATH = "tests/fixtures/inline.ts";
const FIXTURE_TSCONFIG = "./tests/fixtures/tsconfig.json";

const RECOMMENDED_OPTIONS = {
	arrayDestructuring: true,
	arrowParameter: false,
	memberVariableDeclaration: true,
	objectDestructuring: true,
	parameter: true,
	propertyDeclaration: true,
	variableDeclaration: true,
	variableDeclarationIgnoreFunction: false,
	debug: false,
};

const ruleTester = new RuleTester({
	languageOptions: {
		parser,
		parserOptions: {
			project: FIXTURE_TSCONFIG,
		},
	},
});

/**
 * Builds an `errors` entry for a named `expectedTypedefNamed` report.
 *
 * @param {string} name - The identifier name interpolated into the message.
 * @returns {{ messageId: string, data: { name: string } }} The error descriptor.
 */
function namedError(name) {
	return {
		messageId: "expectedTypedefNamed",
		data: {
			name,
		},
	};
}

const VALID_CASES = [
	{
		name: "already-annotated const string",
		code: "const x: string = \"a\";",
		options: [{ variableDeclaration: true }],
	},
	{
		name: "already-annotated function parameter",
		code: "function f(a: number) {}",
		options: [{ parameter: true }],
	},
	{
		name: "default options do not report const without annotation",
		code: "const x = \"a\";",
		options: [{}],
	},
	{
		name: "fixture test-primitive.ts is fully annotated",
		code: readFileSync("tests/fixtures/test-primitive.ts", "utf8"),
		options: [RECOMMENDED_OPTIONS],
		filename: "tests/fixtures/test-primitive.ts",
	},
	{
		name: "fixture test-autoimport.ts is fully annotated (imports already present)",
		code: readFileSync("tests/fixtures/test-autoimport.ts", "utf8"),
		options: [RECOMMENDED_OPTIONS],
		filename: "tests/fixtures/test-autoimport.ts",
	},
	{
		name: "fixture test-coalesce.ts is fully annotated (imports already present)",
		code: readFileSync("tests/fixtures/test-coalesce.ts", "utf8"),
		options: [RECOMMENDED_OPTIONS],
		filename: "tests/fixtures/test-coalesce.ts",
	},
];

const INVALID_CASES = [
	{
		name: "const string literal widens to string",
		code: "const x = \"a\";",
		output: "const x: string = \"a\";",
		options: [{ variableDeclaration: true }],
		errors: [namedError("x")],
	},
	{
		name: "const number literal widens to number",
		code: "const n = 1;",
		output: "const n: number = 1;",
		options: [{ variableDeclaration: true }],
		errors: [namedError("n")],
	},
	{
		name: "const boolean literal widens to boolean",
		code: "const b = true;",
		output: "const b: boolean = true;",
		options: [{ variableDeclaration: true }],
		errors: [namedError("b")],
	},
	{
		name: "bare function parameter reports without fix (no inference node)",
		code: "function f(a) {}",
		output: null,
		options: [{ parameter: true }],
		errors: [namedError("a")],
	},
	{
		name: "function parameter with default infers number",
		code: "function f(a = 1) {}",
		output: "function f(a: number = 1) {}",
		options: [{ parameter: true }],
		errors: [namedError("a")],
	},
	{
		name: "array destructuring of literal tuple annotates the pattern",
		code: "const [a, b] = [1, 2];",
		output: "const [a, b]: [number, number] = [1, 2];",
		options: [{ arrayDestructuring: true }],
		errors: [{ messageId: "expectedTypedef" }],
	},
	{
		name: "class property definition infers number",
		code: "class C { x = 1; }",
		output: "class C { x: number = 1; }",
		options: [{ memberVariableDeclaration: true }],
		errors: [namedError("x")],
	},
];

/**
 * `as const` literal config constants (UPPER_CASE values in `./src/config/**`).
 *
 * These surfaced during dogfooding as cases that forced
 * `// eslint-disable-next-line auto-inferred-types/typedef` comments:
 *
 * 1. A literal like `const X = "error" as const` cannot be widened to
 *    `string` without losing the literal type the consuming code relies on.
 *    The plugin must NOT report it at all (reporting-without-a-fix is a bug).
 * 2. A literal object like `const X = { k: "v" } as const` must stay an
 *    `as const` object (typed via its literal members); the plugin previously
 *    produced a bogus structural annotation
 *    `X: { readonly k: "v" } = { ... } as const` which is wrong on two counts:
 *    it duplicates the literal shape and conflicts with the `as const` assertion.
 *
 * Both are expected to be VALID (fully skipped) once the bug is fixed.
 */
const AS_CONST_VALID_CASES = [
	{
		name: "as const string literal is skipped (cannot be widened)",
		code: "export const RULE_LEVEL_ERROR = \"error\" as const;",
		options: [{ variableDeclaration: true }],
	},
	{
		name: "as const number literal is skipped (cannot be widened)",
		code: "export const HTTP_STATUS = 200 as const;",
		options: [{ variableDeclaration: true }],
	},
	{
		name: "as const boolean literal is skipped (cannot be widened)",
		code: "export const ENABLED = true as const;",
		options: [{ variableDeclaration: true }],
	},
	{
		name: "as const object literal is skipped without a structural annotation",
		code: [
			"export const OPTION_KEYS = {",
			"\tArrayDestructuring: \"arrayDestructuring\",",
			"} as const;",
		].join("\n"),
		options: [{ variableDeclaration: true }],
	},
	{
		name: "as const object with multiple literal members is skipped",
		code: [
			"export const META_KEYS = {",
			"\tArrayDestructuring: \"arrayDestructuring\",",
			"\tArrowParameter: \"arrowParameter\",",
			"\tDebug: \"debug\",",
			"} as const;",
		].join("\n"),
		options: [{ variableDeclaration: true }],
	},
	{
		name: "as const class field value is skipped",
		code: [
			"class C {",
			"\treadonly mode = \"suggestion\" as const;",
			"}",
		].join("\n"),
		options: [{ memberVariableDeclaration: true }],
	},
	{
		name: "as const array destructuring initializer is skipped",
		code: "const [a, b] = [1, 2] as const;",
		options: [{ arrayDestructuring: true, variableDeclaration: true }],
	},
	{
		name: "as const object destructuring initializer is skipped",
		code: [
			"const { a } = { a: 1 } as const;",
		].join("\n"),
		options: [{ objectDestructuring: true, variableDeclaration: true }],
	},
];

/**
 * Documented safety-guard skip cases (README "Safety guards"): initialized
 * bindings whose inferred type is `any`, `never`, `void`, an error type, or
 * `null` in a `let` binding. The compiler cannot emit a safe annotation for
 * these, so the rule must leave them UNREPORTED (else the user is forced to
 * disable the rule). All are expected to be VALID.
 */
const SKIP_GUARD_VALID_CASES = [
	{
		name: "function returning void is not reported",
		code: [
			"function foo(): void {}",
			"const x = foo();",
		].join("\n"),
		options: [{ variableDeclaration: true }],
	},
	{
		name: "function returning never is not reported",
		code: [
			"function foo(): never { throw new Error(\"boom\"); }",
			"const x = foo();",
		].join("\n"),
		options: [{ variableDeclaration: true }],
	},
	{
		name: "let x = null is not reported (null annotation only for const)",
		code: "let x = null;",
		options: [{ variableDeclaration: true }],
	},
	{
		name: "error type symbol is not reported",
		code: [
			"import { missingType } from \"./does-not-exist\";",
			"const x = missingType;",
		].join("\n"),
		options: [{ variableDeclaration: true }],
	},
	{
		name: "for-of declarator is not reported",
		code: [
			"const items: string[] = [];",
			"for (const item of items) { console.log(item); }",
		].join("\n"),
		options: [{ variableDeclaration: true, arrayDestructuring: true }],
	},
];

/**
 * Rest-parameter cases: the rule cannot infer a safe annotation for a rest
 * parameter (the compiler infers `any[]` for an unannotated rest param), so
 * rest parameters are suppressed entirely - both when already annotated and
 * when left unannotated. All are expected to be VALID (no report).
 */
const REST_PARAM_VALID_CASES = [
	{
		name: "already-annotated rest parameter is not reported",
		code: "function f(...args: number[]) {}",
		options: [{ parameter: true }],
	},
	{
		name: "unannotated rest parameter is not reported",
		code: "function f(...args) {}",
		options: [{ parameter: true }],
	},
	{
		name: "already-annotated string-array rest parameter is not reported",
		code: "function f(...rest: string[]) {}",
		options: [{ parameter: true }],
	},
	{
		name: "mixed annotated parameters with rest parameter are not reported",
		code: "function f(a: number, ...rest: string[]) {}",
		options: [{ parameter: true }],
	},
	{
		name: "arrow function with annotated rest parameter is not reported",
		code: "const f = (...args: number[]) => {}",
		options: [{ arrowParameter: true, parameter: true }],
	},
];

/**
 * Rest-parameter cases that still report the non-rest parameters: a bare
 * parameter reports without a fix (no inference node) and a default-value
 * parameter reports with the inferred annotation, exactly as before. The
 * trailing rest parameter is never reported.
 */
const REST_PARAM_INVALID_CASES = [
	{
		name: "bare parameter reports without fix when rest parameter is suppressed",
		code: "function f(a, ...rest) {}",
		output: null,
		options: [{ parameter: true }],
		errors: [namedError("a")],
	},
	{
		name: "default-value parameter is fixed when rest parameter is suppressed",
		code: "function f(a = 1, ...rest) {}",
		output: "function f(a: number = 1, ...rest) {}",
		options: [{ parameter: true }],
		errors: [namedError("a")],
	},
];

/**
 * `variableDeclarationIgnoreFunction: true` skips function-valued
 * initializers (arrow functions and function expressions) for
 * `variableDeclaration` reports - the inferred call signature is left to the
 * reader and the rule stays out of the way. Plain value initializers are
 * still reported and fixed.
 */
const IGNORE_FUNCTION_VALID_CASES = [
	{
		name: "arrow function initializer is ignored with variableDeclarationIgnoreFunction",
		code: "const f = () => 1;",
		options: [{ variableDeclaration: true, variableDeclarationIgnoreFunction: true }],
	},
	{
		name: "function expression initializer is ignored with variableDeclarationIgnoreFunction",
		code: "const f = function () { return 1; };",
		options: [{ variableDeclaration: true, variableDeclarationIgnoreFunction: true }],
	},
];

/**
 * Counterpart of `IGNORE_FUNCTION_VALID_CASES`: the ignore flag only covers
 * function initializers. A plain value still reports and is fixed, and
 * turning the flag off restores reporting for arrow functions (whose inferred
 * call signature `() => number` becomes the annotation).
 */
const IGNORE_FUNCTION_INVALID_CASES = [
	{
		name: "plain value initializer still reports with variableDeclarationIgnoreFunction",
		code: "const f = 1;",
		output: "const f: number = 1;",
		options: [{ variableDeclaration: true, variableDeclarationIgnoreFunction: true }],
		errors: [namedError("f")],
	},
	{
		name: "arrow function initializer reports when ignore flag is off",
		code: "const f = () => 1;",
		output: "const f: () => number = () => 1;",
		options: [{ variableDeclaration: true }],
		errors: [namedError("f")],
	},
];

/**
 * `propertyDeclaration: true` visits `TSPropertySignature` and
 * `TSIndexSignature` nodes inside interfaces. An annotated property is
 * already typed and must not be reported.
 */
const PROPERTY_SIGNATURE_VALID_CASES = [
	{
		name: "annotated property signature is not reported",
		code: "interface I { x: string; }",
		options: [{ propertyDeclaration: true }],
	},
];

/**
 * `propertyDeclaration: true` reports untyped interface members. A named
 * property reports with the member name; an index signature has no binding
 * name and reports anonymously. Neither has an inference node, so neither
 * gets a fix.
 */
const PROPERTY_SIGNATURE_INVALID_CASES = [
	{
		name: "untyped property signature reports without fix",
		code: "interface I { x; }",
		output: null,
		options: [{ propertyDeclaration: true }],
		errors: [namedError("x")],
	},
	{
		name: "untyped index signature reports anonymously without fix",
		code: "interface I { [k: string]; }",
		output: null,
		options: [{ propertyDeclaration: true }],
		errors: [{ messageId: "expectedTypedef" }],
	},
];

/**
 * `parameter: true` also covers TypeScript parameter properties
 * (`constructor(private x: number)`). An already-annotated parameter
 * property is not reported.
 */
const PARAMETER_PROPERTY_VALID_CASES = [
	{
		name: "annotated parameter property is not reported",
		code: "class C { constructor(private x: number) {} }",
		options: [{ parameter: true }],
	},
];

/**
 * `parameter: true` reports untyped parameter properties. A bare parameter
 * property has no inference node and reports without a fix; one with a
 * default value infers the annotation from the initializer.
 */
const PARAMETER_PROPERTY_INVALID_CASES = [
	{
		name: "bare parameter property reports without fix",
		code: "class C { constructor(private x) {} }",
		output: null,
		options: [{ parameter: true }],
		errors: [namedError("x")],
	},
	{
		name: "parameter property with default infers number",
		code: "class C { constructor(public x = 1) {} }",
		output: "class C { constructor(public x: number = 1) {} }",
		options: [{ parameter: true }],
		errors: [namedError("x")],
	},
];

/**
 * Parameter default-value inference: a string-literal default widens to
 * `string` (same widening rule as the existing number-literal default case).
 */
const DEFAULT_VALUE_PARAMETER_CASES = [
	{
		name: "function parameter with string default infers string",
		code: "function f(a = \"x\") {}",
		output: "function f(a: string = \"x\") {}",
		options: [{ parameter: true }],
		errors: [namedError("a")],
	},
];

/**
 * Destructuring edge cases for the `objectDestructuring` /
 * `arrayDestructuring` options. An annotated object pattern is skipped; a
 * `for...of` declarator is skipped via the for-of context predicate even when
 * it destructures an array pattern.
 */
const DESTRUCTURING_EDGE_VALID_CASES = [
	{
		name: "annotated object destructuring pattern is not reported",
		code: "const { a }: { a: number } = { a: 1 };",
		options: [{ objectDestructuring: true, variableDeclaration: true }],
	},
	{
		name: "for-of array destructuring declarator is not reported",
		code: "for (const [a] of [[1]]) {}",
		options: [{ arrayDestructuring: true, variableDeclaration: true }],
	},
];

/**
 * Option-overlap valid cases: when a destructuring option is enabled together
 * with the option of its containing declaration, the destructuring pattern
 * visitor is the single reporter and an already-annotated pattern must not
 * be reported by either visitor. Annotated destructured function parameters
 * are likewise silent under both options.
 */
const DESTRUCTURING_OPTION_OVERLAP_VALID_CASES = [
	{
		name: "annotated array pattern is not reported with both array and variable options",
		code: "const [a]: number[] = [1];",
		options: [{ variableDeclaration: true, arrayDestructuring: true }],
	},
	{
		name: "annotated object parameter is not reported with both object and parameter options",
		code: "function f({ a }: { a: number }) {}",
		options: [{ parameter: true, objectDestructuring: true }],
	},
	{
		name: "annotated array parameter is not reported with both array and parameter options",
		code: "function f([a]: number[]) {}",
		options: [{ parameter: true, arrayDestructuring: true }],
	},
];

/**
 * String-literal-union edge cases. An already-annotated union (const or
 * parameter) is not reported, and an `as`-expression initializer carrying a
 * union type is skipped by the same as-expression predicate that skips
 * `as const` literals.
 */
const UNION_LITERAL_VALID_CASES = [
	{
		name: "annotated string-literal-union const is not reported",
		code: "const s: \"a\" | \"b\" = \"a\";",
		options: [{ variableDeclaration: true }],
	},
	{
		name: "annotated string-literal-union parameter is not reported",
		code: "function f(a: \"a\" | \"b\") {}",
		options: [{ parameter: true }],
	},
	{
		name: "as-expression union initializer is skipped",
		code: "const u = \"a\" as \"a\" | \"b\";",
		options: [{ variableDeclaration: true }],
	},
];

/**
 * Untyped object destructuring: the whole pattern is annotated as one
 * structural type derived from the initializer (the object pattern reports
 * anonymously, not per member).
 *
 * NOTE: only `objectDestructuring` is enabled here. Enabling
 * `variableDeclaration` alongside it produces TWO identical reports for the
 * same pattern (one from the `ObjectPattern` visitor, one from the
 * `VariableDeclarator` visitor) - a duplicate-report bug tracked separately.
 */
const DESTRUCTURING_EDGE_INVALID_CASES = [
	{
		name: "untyped object destructuring annotates the whole pattern",
		code: "const { a } = { a: 1 };",
		output: "const { a }: { a: number; } = { a: 1 };",
		options: [{ objectDestructuring: true }],
		errors: [{ messageId: "expectedTypedef" }],
	},
];

/**
 * Option-overlap invalid cases: a destructuring option enabled together with
 * the option of its containing declaration must produce EXACTLY ONE report
 * for the unannotated pattern - the pattern visitor reports and the
 * containing-declaration path defers. A destructured function parameter has
 * no inference source (no enclosing declarator), so its single report is
 * emitted without a fix; a destructured variable declarator is fixed with
 * the inferred structural type.
 */
const DESTRUCTURING_OPTION_OVERLAP_INVALID_CASES = [
	{
		name: "untyped object pattern reports once with both object and variable options",
		code: "const { a } = { a: 1 };",
		output: "const { a }: { a: number; } = { a: 1 };",
		options: [{ variableDeclaration: true, objectDestructuring: true }],
		errors: [{ messageId: "expectedTypedef" }],
	},
	{
		name: "untyped array pattern reports once with both array and variable options",
		code: "const [a] = [1];",
		output: "const [a]: [number] = [1];",
		options: [{ variableDeclaration: true, arrayDestructuring: true }],
		errors: [{ messageId: "expectedTypedef" }],
	},
	{
		name: "untyped object parameter reports once with both object and parameter options",
		code: "function f({ a }) {}",
		output: null,
		options: [{ parameter: true, objectDestructuring: true }],
		errors: [{ messageId: "expectedTypedef" }],
	},
	{
		name: "untyped object arrow parameter reports once with both object and arrow options",
		code: "const f = ({ a }) => {}",
		output: null,
		options: [{ arrowParameter: true, objectDestructuring: true }],
		errors: [{ messageId: "expectedTypedef" }],
	},
	{
		name: "untyped array parameter reports once with both array and parameter options",
		code: "function f([a]) {}",
		output: null,
		options: [{ parameter: true, arrayDestructuring: true }],
		errors: [{ messageId: "expectedTypedef" }],
	},
];

/**
 * A declaration without an initializer (`let x;`) has no inference node, so
 * it reports the missing annotation without a fix (the compiler only knows
 * the implicit `undefined`-union type, which is not a safe annotation).
 */
const DECLARATION_NO_INIT_CASES = [
	{
		name: "let declaration without initializer reports without fix",
		code: "let x;",
		output: null,
		options: [{ variableDeclaration: true }],
		errors: [namedError("x")],
	},
];

ruleTester.run("typedef", typedefRule, {
	valid: [
		...VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...AS_CONST_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...SKIP_GUARD_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...REST_PARAM_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...IGNORE_FUNCTION_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...PROPERTY_SIGNATURE_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...PARAMETER_PROPERTY_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...DESTRUCTURING_EDGE_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...DESTRUCTURING_OPTION_OVERLAP_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
		...UNION_LITERAL_VALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			options: c.options,
			filename: c.filename ?? FIXTURE_PATH,
		})),
	],
	invalid: [
		...INVALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
		...REST_PARAM_INVALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
		...IGNORE_FUNCTION_INVALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
		...PROPERTY_SIGNATURE_INVALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
		...PARAMETER_PROPERTY_INVALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
		...DEFAULT_VALUE_PARAMETER_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
		...DESTRUCTURING_EDGE_INVALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
		...DESTRUCTURING_OPTION_OVERLAP_INVALID_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
		...DECLARATION_NO_INIT_CASES.map((c) => ({
			name: c.name,
			code: c.code,
			output: c.output,
			options: c.options,
			filename: FIXTURE_PATH,
			errors: c.errors,
		})),
	],
});

/**
 * Auto-import test cases that exercise the full import-resolution pipeline.
 * These use fixture files (under tests/fixtures/) as their `filename` and
 * `code` so the TypeScript parser can resolve cross-file type symbols and
 * path aliases via the fixture tsconfig.
 */
const AUTO_IMPORT_INVALID_CASES = [
	{
		name: "auto-import: infers PaginatedDocs<Article> and inserts import type for both aliases",
		code: readFileSync("tests/fixtures/test-autoimport-untyped.ts", "utf8"),
		output: [
			"import type { PaginatedDocs } from \"@test-types/payload\";",
			"import type { Article } from \"@/payload-types\";",
			"import { getArticles } from \"./services/the-lab-fetch\";",
			"",
			"export function processArticles() {",
			"\tconst result: PaginatedDocs<Article> = getArticles();",
			"\treturn result;",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-autoimport-untyped.ts",
		errors: [namedError("result")],
	},
	{
		name: "import coalescing: existing import type for PaginatedDocs stays, only Article is added",
		code: readFileSync("tests/fixtures/test-coalesce-untyped.ts", "utf8"),
		output: [
			"import type { Article } from \"@/payload-types\";",
			"import type { PaginatedDocs } from \"@test-types/payload\";",
			"",
			"import { getArticles } from \"./services/the-lab-fetch\";",
			"",
			"export function processArticlesCoalesce() {",
			"\tconst result: PaginatedDocs<Article> = getArticles();",
			"\treturn result;",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-coalesce-untyped.ts",
		errors: [namedError("result")],
	},
	{
		name: "import dedup: both types already imported, only annotations are added",
		code: readFileSync("tests/fixtures/test-dedup-untyped.ts", "utf8"),
		output: [
			"import type { PaginatedDocs } from \"@test-types/payload\";",
			"import type { Article } from \"@/payload-types\";",
			"",
			"import { getArticles, getFirstArticle } from \"./services/the-lab-fetch\";",
			"",
			"export function processArticlesDedup() {",
			"\tconst result: PaginatedDocs<Article> = getArticles();",
			"\tconst first: Article | undefined = getFirstArticle(result);",
			"\treturn { result, first };",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-dedup-untyped.ts",
		errors: [namedError("result"), namedError("first")],
	},
	{
		name: "self-import skip: type declared in same file is not imported",
		code: readFileSync("tests/fixtures/test-self-import.ts", "utf8"),
		output: [
			"export interface LocalType {",
			"\tid: number;",
			"\tvalue: string;",
			"}",
			"",
			"export function makeLocal() {",
			"\tconst item: LocalType = {",
			"\t\tid: 1,",
			"\t\tvalue: \"hello\",",
			"\t};",
			"\treturn item;",
			"}",
			"",
			"export function processLocal() {",
			"\tconst item: LocalType = makeLocal();",
			"\treturn item;",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-self-import.ts",
		errors: [namedError("item")],
	},
	{
		name: "express node_modules import: infers Express type and inserts import type from @types/express-serve-static-core",
		code: readFileSync("tests/fixtures/test-express.ts", "utf8"),
		output: [
			"import type { Express } from \"@types/express-serve-static-core\";",
			"import express from \"express\";",
			"",
			"export function makeApp() {",
			"\tconst app: Express = express();",
			"\treturn app;",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-express.ts",
		errors: [namedError("app")],
	},
	{
		name: "react global type qualification: useState infers React.Dispatch<React.SetStateAction<number>> without importing @types/react",
		code: readFileSync("tests/fixtures/test-react.tsx", "utf8"),
		output: [
			"import { useState } from \"react\";",
			"",
			"export function useCounter() {",
			"\tconst [count, setCount]: [number, React.Dispatch<React.SetStateAction<number>>] = useState(0);",
			"\treturn { count, setCount };",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true, arrayDestructuring: true }],
		filename: "tests/fixtures/test-react.tsx",
		errors: [
			{ messageId: "expectedTypedef" },
		],
	},
	{
		name: "import-order regression: new import type is inserted before the first import, not after the last",
		code: readFileSync("tests/fixtures/test-import-order.ts", "utf8"),
		output: [
			"import type { PaginatedDocs } from \"@test-types/payload\";",
			"import type { Article } from \"@/payload-types\";",
			"import { getArticles } from \"./services/the-lab-fetch\";",
			"",
			"export function processArticles() {",
			"\tconst result: PaginatedDocs<Article> = getArticles();",
			"\treturn result;",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-import-order.ts",
		errors: [namedError("result")],
	},
	{
		name: "indexed-access: long property-access type is shortened to ObjectType[\"prop\"]",
		code: readFileSync("tests/fixtures/test-indexed-access.ts", "utf8"),
		output: [
			"import type { Article } from \"@/payload-types\";",
			"",
			"export function processBuilderData(article: Article) {",
			"\tconst builderData: Article[\"builderData\"] = article.builderData;",
			"\treturn builderData;",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-indexed-access.ts",
		errors: [namedError("builderData")],
	},
	{
		name: "union-property-access: property access on a union object type is shortened via the non-null constituent symbol",
		code: readFileSync("tests/fixtures/test-union-property-access.ts", "utf8"),
		output: [
			"import type { Article } from \"@/payload-types\";",
			"",
			"export function processUnionData(article: Article | null) {",
			"\tconst builderData: Article[\"builderData\"] = article?.builderData;",
			"\treturn builderData;",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-union-property-access.ts",
		errors: [namedError("builderData")],
	},
	{
		name: "indexed-access: long element-access type is shortened to AnnotationText[number]",
		code: readFileSync("tests/fixtures/test-element-access.ts", "utf8"),
		output: [
			"import type { Article } from \"@/payload-types\";",
			"",
			"export function processSections(article: Article) {",
			"\tconst existingSections: NonNullable<Article[\"builderData\"]>[\"sections\"] = article.builderData?.sections ?? [];",
			"\tconst section: NonNullable<Article[\"builderData\"]>[\"sections\"][number] = existingSections[0];",
			"\treturn section;",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-element-access.ts",
		errors: [namedError("section")],
	},
	{
		name: "element-access-destructured: destructured binding element type resolves via compiler + property annotation",
		code: readFileSync("tests/fixtures/test-element-access-destructured.ts", "utf8"),
		output: [
			"import type { Article } from \"@/payload-types\";",
			"",
			"export type OutlineSection = NonNullable<",
			"\tNonNullable<NonNullable<Article[\"builderData\"]>[\"outline\"]>[\"sections\"]",
			">[number];",
			"",
			"export type SectionData = NonNullable<NonNullable<Article[\"builderData\"]>[\"sections\"]>[number];",
			"",
			"export interface ComputeAllVisibleSectionsParams {",
			"\toutlineSections: OutlineSection[];",
			"\tsectionsArray: SectionData[];",
			"}",
			"",
			"export function computeAllVisibleSections(",
			"\tparams: ComputeAllVisibleSectionsParams,",
			"): OutlineSection[] {",
			"\tconst {",
			"\t\toutlineSections,",
			"\t} = params;",
			"",
			"\tconst outlineSection: OutlineSection = outlineSections[0];",
			"\treturn [outlineSection];",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-element-access-destructured.ts",
		errors: [namedError("outlineSection")],
	},
	{
		name: "destructuring-named: whole-pattern annotation uses the named interface when destructuring from a named-typed parameter",
		code: readFileSync("tests/fixtures/test-destructuring-named.ts", "utf8"),
		output: [
			"import type { Article } from \"@/payload-types\";",
			"",
			"export interface ProcessParams {",
			"\ttitle: string;",
			"\tarticle: Article;",
			"\tcount: number;",
			"}",
			"",
			"export function processArticles(params: ProcessParams) {",
			"\tconst {",
			"\t\ttitle,",
			"\t\tarticle,",
			"\t\tcount,",
			"\t}: ProcessParams = params;",
			"\treturn { title, article, count };",
			"}",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true, objectDestructuring: true }],
		filename: "tests/fixtures/test-destructuring-named.ts",
		errors: [{ messageId: "expectedTypedef" }],
	},
	{
		name: "same-file-interface: UPPER_CASE const object literal is annotated with a matching same-file interface",
		code: readFileSync("tests/fixtures/test-same-file-interface.ts", "utf8"),
		output: [
			"export interface TestData {",
			"\tfirstReferenceHeading: string;",
			"\tsecondFallbackHref: string;",
			"\tthirdExternalRel: string;",
			"\tfourthExternalTarget: string;",
			"\tfifthEmptyAltText: string;",
			"}",
			"",
			"export const TEST_DATA: TestData = {",
			"\tfirstReferenceHeading: \"References\",",
			"\tsecondFallbackHref: \"#\",",
			"\tthirdExternalRel: \"noopener noreferrer\",",
			"\tfourthExternalTarget: \"_blank\",",
			"\tfifthEmptyAltText: \"\",",
			"};",
			"",
		].join("\n"),
		options: [{ variableDeclaration: true }],
		filename: "tests/fixtures/test-same-file-interface.ts",
		errors: [namedError("TEST_DATA")],
	},
];

const autoImportRuleTester = new RuleTester({
	languageOptions: {
		parser,
		parserOptions: {
			project: FIXTURE_TSCONFIG,
		},
	},
});

autoImportRuleTester.run("typedef-auto-import", typedefRule, {
	valid: [],
	invalid: AUTO_IMPORT_INVALID_CASES.map((c) => ({
		name: c.name,
		code: c.code,
		output: c.output,
		options: c.options,
		filename: c.filename,
		errors: c.errors,
	})),
});

/**
 * Debug-option behavior: the `debug` flag emits `[auto-inferred-types]` lines
 * to `process.stderr` and must not alter the autofix output. Stderr capture
 * uses a per-file `sinon.spy` (restored in `after`), mirroring the per-file
 * sinon pattern in `_source-eslint/tests/lib/rule-tester/rule-tester.js`.
 *
 * `RuleTester.run` registers Mocha test cases dynamically, so the spy is
 * installed in `before` and asserted in `after` to span every case it emits.
 */
describe("debug option", () => {
	let stderrSpy;

	before(() => {
		stderrSpy = sinon.spy(process.stderr, "write");
	});

	after(() => {
		const debugLines = stderrSpy.getCalls()
			.map((call) => call.args[0])
			.filter((arg) => typeof arg === "string" && arg.startsWith("[auto-inferred-types]"));

		stderrSpy.restore();

		if (debugLines.length === 0) {
			throw new Error("Expected at least one [auto-inferred-types] debug line on stderr.");
		}
	});

	const debugRuleTester = new RuleTester({
		languageOptions: {
			parser,
			parserOptions: {
				project: FIXTURE_TSCONFIG,
			},
		},
	});

	debugRuleTester.run("typedef", typedefRule, {
		valid: [
			{
				name: "debug rest parameter is suppressed without a report",
				code: "function f(...rest) {}",
				options: [{ parameter: true, debug: true }],
				filename: FIXTURE_PATH,
			},
		],
		invalid: [
			{
				name: "debug does not mutate fix output",
				code: "const x = \"a\";",
				output: "const x: string = \"a\";",
				options: [{ variableDeclaration: true, debug: true }],
				filename: FIXTURE_PATH,
				errors: [namedError("x")],
			},
		],
	});
});
