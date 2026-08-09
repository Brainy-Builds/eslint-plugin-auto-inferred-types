import {
	AST_NODE_TYPES,
	ESLintUtils,
} from "@typescript-eslint/utils";
import ts from "typescript";

import {
	MAX_INFERRED_TYPE_LENGTH,
} from "@config/rules/typedef-limits";

import {
	resolveAliasedSymbol,
} from "@utils/symbol-resolution";
import {
	isAsExpressionInitializer,
} from "@utils/typedef-shared";

import type {
	GetInferredTypeTextParams,
	QualifyKnownGlobalTypeParams,
	TypeContainsErrorParams,
	WidenLiteralTypeAnnotationParams,
} from "@types-internal/utils/type-imports-types";
import type {
	ParserServicesWithTypeInformation,
	TSESTree,
} from "@typescript-eslint/utils";

/**
 * Get the TypeScript-inferred type text for a node. This is the annotation
 * string that will be inserted (e.g. `Article[]`, `PaginatedDocs<Article>`,
 * `string`).
 *
 * Skips `any`, `never`, error types, `void`, and empty text. Gates `null`
 * to `const`-only bindings via `isConstVariableDeclarationInitializer` so
 * that `let x = null` is not unsoundly narrowed. Widens literal types to
 * their primitive counterparts (`42` -> `number`). When the widened type
 * text exceeds `MAX_INFERRED_TYPE_LENGTH` and the initializer is a property
 * access on a named type, produces a shorter indexed-access form (e.g.
 * `Article["builderData"]` instead of the expanded object shape).
 *
 * @param {GetInferredTypeTextParams} params - The parameters object.
 * @param {Readonly<TSESLint.RuleContext<string, unknown[]>>} params.context - The ESLint rule context.
 * @param {TSESTree.Node} params.inferenceNode - The node whose inferred type will be extracted.
 * @returns {string | undefined} The annotation string, or `undefined` when inference is not applicable.
 */
function getInferredTypeText(
	params: GetInferredTypeTextParams,
): string | undefined {
	const {
		context,
		inferenceNode,
	}: GetInferredTypeTextParams = params;

	const isExplicitlyAsserted: boolean = isAsExpressionInitializer(
		inferenceNode,
	);
	if (
		isExplicitlyAsserted
	) {
		const skippedAsExpression: undefined = undefined;
		return skippedAsExpression;
	}

	const services: ParserServicesWithTypeInformation = ESLintUtils.getParserServices(context);
	const type: ts.Type = services.getTypeAtLocation(inferenceNode);

	const guardResult: GuardResult = runTypeGuards({
		type,
		inferenceNode,
		services,
	});
	if (
		guardResult.rejected
	) {
		const rejected: undefined = undefined;
		return rejected;
	}

	const checker: ts.TypeChecker = services.program.getTypeChecker();
	const tsNode: ts.Node = services.esTreeNodeToTSNodeMap.get(inferenceNode);
	const formatFlags: ts.TypeFormatFlags = (
		ts.TypeFormatFlags.NoTruncation
		| ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope
	);
	const rawTypeText: string = checker.typeToString(
		type,
		tsNode,
		formatFlags,
	);
	const typeText: string = rawTypeText.trim();

	const widened: string = widenLiteralTypeAnnotation({
		type,
		checker,
		typeText,
	});

	const shortened: string | undefined = shortenViaIndexedAccess({
		inferenceNode,
		typeText: widened,
		services,
	});

	const result: string | undefined = shortened ?? widened;

	return result;
}

/**
 * Result of running the type guard checks on an inferred type.
 */
interface GuardResult {
	rejected: boolean;
}

/**
 * Run all type-safety guards (any, never, error, void/empty, error-like,
 * null-on-let) and return whether the type should be rejected. Each guard
 * mirrors a `return undefined` clause previously inlined in
 * `getInferredTypeText`.
 *
 * @param {object} params - The parameters object.
 * @param {ts.Type} params.type - The TypeScript type to check.
 * @param {TSESTree.Node} params.inferenceNode - The initializer node.
 * @param {ParserServicesWithTypeInformation} params.services - The parser services with type info.
 * @returns {GuardResult} Whether the type was rejected by any guard.
 */
function runTypeGuards(
	params: {
		type: ts.Type;
		inferenceNode: TSESTree.Node;
		services: ParserServicesWithTypeInformation;
	},
): GuardResult {
	const {
		type,
		inferenceNode,
		services,
	}: { type: ts.Type; inferenceNode: TSESTree.Node; services: ParserServicesWithTypeInformation; } = params;

	const isAnyType: boolean = (type.flags & ts.TypeFlags.Any) !== 0;
	if (
		isAnyType
	) {
		const rejected: GuardResult = { rejected: true };
		return rejected;
	}

	const isNeverType: boolean = (type.flags & ts.TypeFlags.Never) !== 0;
	if (
		isNeverType
	) {
		const rejected: GuardResult = { rejected: true };
		return rejected;
	}

	const checker: ts.TypeChecker = services.program.getTypeChecker();
	const hasError: boolean = typeContainsError({
		type,
		checker,
	});
	if (
		hasError
	) {
		const rejected: GuardResult = { rejected: true };
		return rejected;
	}

	const tsNode: ts.Node = services.esTreeNodeToTSNodeMap.get(inferenceNode);
	const formatFlags: ts.TypeFormatFlags = (
		ts.TypeFormatFlags.NoTruncation
		| ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope
	);
	const rawTypeText: string = checker.typeToString(
		type,
		tsNode,
		formatFlags,
	);
	const typeText: string = rawTypeText.trim();

	const isEmptyOrVoid: boolean = (
		typeText.length === 0
		|| typeText === "void"
	);
	if (
		isEmptyOrVoid
	) {
		const rejected: GuardResult = { rejected: true };
		return rejected;
	}

	const isErrorLike: boolean = (
		typeText.includes("error")
		|| typeText === "never[]"
		|| typeText === "never"
	);
	if (
		isErrorLike
	) {
		const rejected: GuardResult = { rejected: true };
		return rejected;
	}

	if (
		typeText === "null"
	) {
		const isConstInitializer: boolean = isConstVariableDeclarationInitializer(inferenceNode);
		if (
			isConstInitializer === false
		) {
			const rejected: GuardResult = { rejected: true };
			return rejected;
		}
	}

	const accepted: GuardResult = { rejected: false };
	return accepted;
}

/**
 * When the inferred type text exceeds `MAX_INFERRED_TYPE_LENGTH`, attempt to
 * produce a shorter annotation via an indexed-access form. Two patterns are
 * handled:
 *
 * 1. Property access (`article.builderData`): if the object's type has a
 *    named symbol (e.g. `Article`), the annotation `Article["builderData"]`
 *    is equivalent to the expanded type but far shorter.
 * 2. Element access (`arr[i]`): if the array variable has an explicit type
 *    annotation in the source code (e.g. `NonNullable<Article["builderData"]>["sections"]`),
 *    the annotation `AnnotationText[number]` is equivalent to the element
 *    type but far shorter.
 *
 * Returns `undefined` when no shorter form applies.
 *
 * @param {object} params - The parameters object.
 * @param {TSESTree.Node} params.inferenceNode - The initializer node.
 * @param {string} params.typeText - The full widened type text.
 * @param {ParserServicesWithTypeInformation} params.services - The parser services with type info.
 * @returns {string | undefined} The shorter indexed-access type text, or `undefined`.
 */
function shortenViaIndexedAccess(
	params: {
		inferenceNode: TSESTree.Node;
		typeText: string;
		services: ParserServicesWithTypeInformation;
	},
): string | undefined {
	const {
		inferenceNode,
		typeText,
		services,
	}: { inferenceNode: TSESTree.Node; typeText: string; services: ParserServicesWithTypeInformation; } = params;

	if (
		typeText.length <= MAX_INFERRED_TYPE_LENGTH
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	if (
		inferenceNode.type === AST_NODE_TYPES.MemberExpression
	) {
		const memberResult: string | undefined = shortenMemberExpression({
			memberExpr: inferenceNode,
			services,
		});
		return memberResult;
	}

	if (
		inferenceNode.type === AST_NODE_TYPES.ChainExpression
	) {
		const chainResult: string | undefined = shortenChainExpression({
			chainExpr: inferenceNode,
			services,
		});
		return chainResult;
	}

	const noShortening: undefined = undefined;
	return noShortening;
}

/**
 * Produce a shorter indexed-access type for a `MemberExpression` initializer.
 * Two cases are handled:
 *
 * 1. Non-computed (`article.builderData`): when the object's type has a
 *    named symbol, the annotation `SymbolName["prop"]` is equivalent to
 *    the full expanded type.
 * 2. Computed (`arr[i]`): when the array variable has an explicit type
 *    annotation in the source code, the annotation `AnnotationText[number]`
 *    is equivalent to the element type.
 *
 * @param {object} params - The parameters object.
 * @param {TSESTree.MemberExpression} params.memberExpr - The member expression.
 * @param {ParserServicesWithTypeInformation} params.services - The parser services with type info.
 * @returns {string | undefined} The shorter type text, or `undefined`.
 */
function shortenMemberExpression(
	params: {
		memberExpr: TSESTree.MemberExpression;
		services: ParserServicesWithTypeInformation;
	},
): string | undefined {
	const {
		memberExpr,
		services,
	}: { memberExpr: TSESTree.MemberExpression; services: ParserServicesWithTypeInformation; } = params;

	if (
		memberExpr.computed === true
	) {
		const elementResult: string | undefined = shortenElementAccess({
			memberExpr,
			services,
		});
		return elementResult;
	}

	const propertyNode: TSESTree.Identifier = memberExpr.property as TSESTree.Identifier;
	const propertyName: string = propertyNode.name;

	const checker: ts.TypeChecker = services.program.getTypeChecker();
	const objectNode: TSESTree.Node = memberExpr.object;
	const objectType: ts.Type = services.getTypeAtLocation(objectNode);
	const objectSymbol: ts.Symbol | undefined = objectType.aliasSymbol ?? objectType.getSymbol();

	if (
		objectSymbol === undefined
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const resolvedSymbol: ts.Symbol = resolveAliasedSymbol({
		symbol: objectSymbol,
		checker,
	});
	const declarations: readonly ts.Declaration[] | undefined = resolvedSymbol.declarations;

	if (
		declarations === undefined
		|| declarations.length === 0
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const indexedType: string = `${resolvedSymbol.name}["${propertyName}"]`;

	if (
		indexedType.length > MAX_INFERRED_TYPE_LENGTH
	) {
		const stillTooLong: undefined = undefined;
		return stillTooLong;
	}

	return indexedType;
}

/**
 * Produce a shorter indexed-access type for a computed `MemberExpression`
 * (element access, e.g. `arr[i]`). When the array variable has an explicit
 * type annotation in the source code, the annotation
 * `AnnotationText[number]` is equivalent to the element type but avoids
 * expanding the full object shape.
 *
 * @param {object} params - The parameters object.
 * @param {TSESTree.MemberExpression} params.memberExpr - The computed member expression.
 * @param {ParserServicesWithTypeInformation} params.services - The parser services with type info.
 * @returns {string | undefined} The shorter type text, or `undefined`.
 */
function shortenElementAccess(
	params: {
		memberExpr: TSESTree.MemberExpression;
		services: ParserServicesWithTypeInformation;
	},
): string | undefined {
	const {
		memberExpr,
		services,
	}: { memberExpr: TSESTree.MemberExpression; services: ParserServicesWithTypeInformation; } = params;

	const arrayNode: TSESTree.Node = memberExpr.object;

	if (
		arrayNode.type !== AST_NODE_TYPES.Identifier
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const arrayIdentifier: TSESTree.Identifier = arrayNode;
	const tsArrayNode: ts.Node = services.esTreeNodeToTSNodeMap.get(arrayIdentifier);
	const checker: ts.TypeChecker = services.program.getTypeChecker();
	const arraySymbol: ts.Symbol | undefined = checker.getSymbolAtLocation(tsArrayNode);

	if (
		arraySymbol?.valueDeclaration === undefined
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const arrayDecl: ts.Node = arraySymbol.valueDeclaration;
	if (
		!ts.isVariableDeclaration(arrayDecl)
		|| arrayDecl.type === undefined
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const sourceFile: ts.SourceFile = arrayDecl.getSourceFile();
	const annotationText: string = arrayDecl.type.getText(sourceFile).trim();

	const elementType: string = `${annotationText}[number]`;

	if (
		elementType.length > MAX_INFERRED_TYPE_LENGTH
	) {
		const stillTooLong: undefined = undefined;
		return stillTooLong;
	}

	return elementType;
}

/**
 * Handle a `ChainExpression` initializer (optional chaining). Unwraps the
 * inner expression and delegates to `shortenMemberExpression` when the inner
 * expression is a `MemberExpression`.
 *
 * @param {object} params - The parameters object.
 * @param {TSESTree.ChainExpression} params.chainExpr - The chain expression.
 * @param {ParserServicesWithTypeInformation} params.services - The parser services with type info.
 * @returns {string | undefined} The shorter type text, or `undefined`.
 */
function shortenChainExpression(
	params: {
		chainExpr: TSESTree.ChainExpression;
		services: ParserServicesWithTypeInformation;
	},
): string | undefined {
	const {
		chainExpr,
		services,
	}: { chainExpr: TSESTree.ChainExpression; services: ParserServicesWithTypeInformation; } = params;

	const inner: TSESTree.Node = chainExpr.expression;

	if (
		inner.type !== AST_NODE_TYPES.MemberExpression
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const memberResult: string | undefined = shortenMemberExpression({
		memberExpr: inner,
		services,
	});
	return memberResult;
}

/**
 * Determine whether the given inference node is the initializer of a
 * `const` variable declaration. This gates `null`-type annotations:
 * `const x = null` is safe to annotate as `: null` (the binding can never
 * be reassigned), but `let x = null` would be unsoundly narrowed.
 *
 * @param {TSESTree.Node} inferenceNode - The node to inspect.
 * @returns {boolean} `true` when the node is a `const` variable initializer, otherwise `false`.
 */
function isConstVariableDeclarationInitializer(
	inferenceNode: TSESTree.Node,
): boolean {
	const declarator: TSESTree.Node | undefined = inferenceNode.parent;

	if (
		declarator?.type !== AST_NODE_TYPES.VariableDeclarator
	) {
		const notDeclarator: boolean = false;
		return notDeclarator;
	}

	const variableDeclarator: TSESTree.VariableDeclarator = declarator;
	const declaration: TSESTree.VariableDeclaration = variableDeclarator.parent;
	const isConst: boolean = declaration.kind === "const";

	return isConst;
}

/**
 * Widen literal types to their primitive counterparts so the annotation
 * reads `: string` instead of `: "hello"`. Handles unions of all-string,
 * all-number, and all-boolean literals. Falls through to
 * `qualifyKnownGlobalType` for non-literal types.
 *
 * @param {WidenLiteralTypeAnnotationParams} params - The parameters object.
 * @param {ts.Type} params.type - The TypeScript type to widen.
 * @param {ts.TypeChecker} params.checker - The type checker for symbol resolution.
 * @param {string} params.typeText - The current type text.
 * @returns {string} The widened type text, or the qualified global type text.
 */
function widenLiteralTypeAnnotation(
	params: WidenLiteralTypeAnnotationParams,
): string {
	const {
		type,
		checker,
		typeText,
	}: WidenLiteralTypeAnnotationParams = params;

	const isStringLiteral: boolean = (type.flags & ts.TypeFlags.StringLiteral) !== 0;
	if (
		isStringLiteral
	) {
		const widenedString: string = "string";
		return widenedString;
	}

	const isNumberLiteral: boolean = (type.flags & ts.TypeFlags.NumberLiteral) !== 0;
	if (
		isNumberLiteral
	) {
		const widenedNumber: string = "number";
		return widenedNumber;
	}

	const isBooleanLiteral: boolean = (type.flags & ts.TypeFlags.BooleanLiteral) !== 0;
	if (
		isBooleanLiteral
	) {
		const widenedBoolean: string = "boolean";
		return widenedBoolean;
	}

	const isUnion: boolean = (type.flags & ts.TypeFlags.Union) !== 0;
	if (
		isUnion
	) {
		const unionType: ts.UnionType = type as ts.UnionType;
		const widened: string | undefined = widenUnionLiteralType(
			unionType,
		);
		if (
			widened !== undefined
		) {
			return widened;
		}
	}

	const qualified: string = qualifyKnownGlobalType({
		type,
		typeText,
		checker,
	});

	return qualified;
}

/**
 * Check whether all constituent types of a union are the same literal kind
 * and return the widened primitive name if so.
 *
 * @param {ts.UnionType} unionType - The union type to inspect.
 * @returns {string | undefined} The widened primitive name, or `undefined` when the union is mixed.
 */
function widenUnionLiteralType(
	unionType: ts.UnionType,
): string | undefined {
	const constituentTypes: readonly ts.Type[] = unionType.types;

	const allStringLiterals: boolean = constituentTypes.every(
		(constituent: ts.Type): boolean => {
			const isStringLiteral: boolean = (
				(constituent.flags & ts.TypeFlags.StringLiteral) !== 0
			);
			return isStringLiteral;
		},
	);
	if (
		allStringLiterals
	) {
		const widened: string = "string";
		return widened;
	}

	const allNumberLiterals: boolean = constituentTypes.every(
		(constituent: ts.Type): boolean => {
			const isNumberLiteral: boolean = (
				(constituent.flags & ts.TypeFlags.NumberLiteral) !== 0
			);
			return isNumberLiteral;
		},
	);
	if (
		allNumberLiterals
	) {
		const widened: string = "number";
		return widened;
	}

	const allBooleanLiterals: boolean = constituentTypes.every(
		(constituent: ts.Type): boolean => {
			const isBooleanLiteral: boolean = (
				(constituent.flags & ts.TypeFlags.BooleanLiteral) !== 0
			);
			return isBooleanLiteral;
		},
	);
	if (
		allBooleanLiterals
	) {
		const widened: string = "boolean";
		return widened;
	}

	const notUniform: undefined = undefined;
	return notUniform;
}

/**
 * Prefer `React.*` qualified names for DefinitelyTyped React exports.
 * Also qualifies the `JSX` namespace as `React.JSX` since `@types/react`
 * defines it inside the React namespace.
 *
 * @param {QualifyKnownGlobalTypeParams} params - The parameters object.
 * @param {ts.Type} params.type - The TypeScript type to qualify.
 * @param {string} params.typeText - The current type text.
 * @param {ts.TypeChecker} params.checker - The type checker for resolving aliased symbols.
 * @returns {string} The qualified type text, or the original if no qualification applies.
 */
function qualifyKnownGlobalType(
	params: QualifyKnownGlobalTypeParams,
): string {
	const {
		type,
		typeText,
		checker,
	}: QualifyKnownGlobalTypeParams = params;

	const symbol: ts.Symbol | undefined = type.aliasSymbol ?? type.getSymbol();

	if (
		symbol === undefined
	) {
		return typeText;
	}

	const resolvedSymbol: ts.Symbol = resolveAliasedSymbol({
		symbol,
		checker,
	});
	const declarations: readonly ts.Declaration[] | undefined = resolvedSymbol.declarations;

	if (
		declarations === undefined
		|| declarations.length === 0
	) {
		return typeText;
	}

	const declaration: ts.Declaration = declarations[0];
	const declarationFile: string = declaration.getSourceFile().fileName.replace(/\\/g, "/");

	const isReactTypes: boolean = declarationFile.includes("node_modules/@types/react/");
	const isUnqualified: boolean = (
		!typeText.includes(".")
		&& typeText !== "React"
	);

	if (
		isReactTypes
		&& isUnqualified
	) {
		const qualified: string = `React.${typeText}`;
		return qualified;
	}

	const isJsxPrefixed: boolean = typeText.startsWith("JSX.");
	if (
		isJsxPrefixed
		&& isReactTypes
	) {
		const qualified: string = `React.${typeText}`;
		return qualified;
	}

	return typeText;
}

/**
 * Check if a type has error flags: the `Any` flag, or a resolved symbol
 * with no declarations.
 *
 * @param {TypeContainsErrorParams} params - The parameters object.
 * @param {ts.Type} params.type - The TypeScript type to check.
 * @param {ts.TypeChecker} params.checker - The type checker for resolving aliased symbols.
 * @returns {boolean} `true` when the type contains an error, otherwise `false`.
 */
function typeContainsError(
	params: TypeContainsErrorParams,
): boolean {
	const {
		type,
		checker,
	}: TypeContainsErrorParams = params;

	const isAnyType: boolean = (type.flags & ts.TypeFlags.Any) !== 0;
	if (
		isAnyType
	) {
		const hasError: boolean = true;
		return hasError;
	}

	const symbol: ts.Symbol | undefined = type.aliasSymbol ?? type.getSymbol();

	if (
		symbol === undefined
	) {
		const noError: boolean = false;
		return noError;
	}

	const resolvedSymbol: ts.Symbol = resolveAliasedSymbol({
		symbol,
		checker,
	});
	const declarations: readonly ts.Declaration[] | undefined = resolvedSymbol.declarations;

	if (
		declarations === undefined
		|| declarations.length === 0
	) {
		const hasError: boolean = true;
		return hasError;
	}

	const noError: boolean = false;
	return noError;
}

export {
	getInferredTypeText,
	isConstVariableDeclarationInitializer,
	widenLiteralTypeAnnotation,
	qualifyKnownGlobalType,
	typeContainsError,
};
