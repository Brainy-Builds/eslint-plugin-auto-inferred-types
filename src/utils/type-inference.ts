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
	ResolveObjectSymbolFromUnionParams,
	ResolveResultTypeSymbolParams,
	ShortenViaAliasSymbolParams,
	ShortenViaSameFileInterfaceParams,
	TypeContainsErrorParams,
	WidenLiteralTypeAnnotationParams,
} from "@types-internal/utils/type-imports-types";
import type {
	ParserServicesWithTypeInformation,
	TSESLint,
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

	const aliasShortened: string | undefined = shortenViaAliasSymbol({
		type,
		typeText: widened,
		checker,
		tsNode,
	});
	if (
		aliasShortened !== undefined
	) {
		return aliasShortened;
	}

	const sameFileInterface: string | undefined = shortenViaSameFileInterface({
		context,
		inferenceNode,
		services,
		typeText: widened,
	});
	if (
		sameFileInterface !== undefined
	) {
		return sameFileInterface;
	}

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
 * produce a shorter annotation by re-rendering the type with alias-preserving
 * flags. When the type carries a named `aliasSymbol` (type alias) or a named
 * `getSymbol()` (interface), `checker.typeToString` with
 * `UseAliasDefinedOutsideCurrentScope` emits the short alias name (e.g.
 * `ArticleWorkflowDataReturn`) instead of the expanded structural form.
 *
 * This is a safety net for cases where the `typeText` was modified after the
 * initial `typeToString` call (e.g. by `widenLiteralTypeAnnotation` or
 * `qualifyKnownGlobalType`) and the modified form is longer than the alias.
 * Returns `undefined` when no shortening applies (the type is already short,
 * has no named symbol, or the re-rendered form is identical or still too long).
 *
 * @param {ShortenViaAliasSymbolParams} params - The parameters object.
 * @param {ts.Type} params.type - The TypeScript type to inspect.
 * @param {string} params.typeText - The current (potentially long) type text.
 * @param {ts.TypeChecker} params.checker - The TypeScript type checker.
 * @param {ts.Node} params.tsNode - The TypeScript node for context-aware rendering.
 * @returns {string | undefined} The shorter alias type text, or `undefined`.
 */
function shortenViaAliasSymbol(
	params: ShortenViaAliasSymbolParams,
): string | undefined {
	const {
		type,
		typeText,
		checker,
		tsNode,
	}: ShortenViaAliasSymbolParams = params;

	if (
		typeText.length <= MAX_INFERRED_TYPE_LENGTH
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const aliasSymbol: ts.Symbol | undefined = (
		type.aliasSymbol
		?? type.getSymbol()
	);
	if (
		aliasSymbol === undefined
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const formatFlags: ts.TypeFormatFlags = (
		ts.TypeFormatFlags.NoTruncation
		| ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope
	);
	const aliasText: string = checker.typeToString(
		type,
		tsNode,
		formatFlags,
	).trim();

	if (
		aliasText.length > MAX_INFERRED_TYPE_LENGTH
		|| aliasText === typeText
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	return aliasText;
}

/**
 * When the inferred type text exceeds `MAX_INFERRED_TYPE_LENGTH` and the
 * initializer is an object literal, scan the current source file for a
 * same-file `interface` declaration whose property names match the object
 * literal's property names exactly (same names, same count). When a match
 * is found, the interface name is returned as the annotation text so the
 * binding is annotated with the named interface (e.g.
 * `const X: ContentShape = { ... }`) instead of an expanded structural type.
 *
 * The match is on property NAMES only, not types. The object literal must
 * not contain spread (`...other`) or computed (`[key]: value`) properties,
 * since their property sets are not statically known from the AST alone.
 * Only `TSInterfaceDeclaration` nodes are considered (not `TSTypeLiteral`
 * or `TSIntersectionType`) because interfaces are the canonical named shape.
 *
 * @param {ShortenViaSameFileInterfaceParams} params - The parameters object.
 * @param {Readonly<TSESLint.RuleContext<string, unknown[]>>} params.context - The ESLint rule context.
 * @param {TSESTree.Node} params.inferenceNode - The initializer node.
 * @param {ParserServicesWithTypeInformation} params.services - The parser services with type info.
 * @param {string} params.typeText - The current (potentially long) type text.
 * @returns {string | undefined} The matching interface name, or `undefined`.
 */
function shortenViaSameFileInterface(
	params: ShortenViaSameFileInterfaceParams,
): string | undefined {
	const {
		context,
		inferenceNode,
		services,
		typeText,
	}: ShortenViaSameFileInterfaceParams = params;

	if (
		typeText.length <= MAX_INFERRED_TYPE_LENGTH
	) {
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const objectLiteral: TSESTree.ObjectExpression | undefined = resolveObjectLiteralInitializer(
		inferenceNode,
	);
	if (
		objectLiteral === undefined
	) {
		const noMatch: undefined = undefined;
		return noMatch;
	}

	const objectPropertyNames: string[] | undefined = collectObjectLiteralPropertyNames(
		objectLiteral,
	);
	if (
		objectPropertyNames === undefined
	) {
		const noMatch: undefined = undefined;
		return noMatch;
	}

	const interfaceName: string | undefined = findMatchingInterfaceName({
		context,
		inferenceNode,
		services,
		objectPropertyNames,
	});

	return interfaceName;
}

/**
 * Resolve the `ObjectExpression` from an inference node. The inference node
 * is the initializer of a `VariableDeclarator` (set by `visitVariableDeclarator`
 * as `node.init`), so when it is an `ObjectExpression`, its parent is the
 * `VariableDeclarator` that owns it. Returns `undefined` when the inference
 * node is not an `ObjectExpression` or its parent is not a
 * `VariableDeclarator`.
 *
 * @param {TSESTree.Node} inferenceNode - The initializer node to inspect.
 * @returns {TSESTree.ObjectExpression | undefined} The object literal, or `undefined`.
 */
function resolveObjectLiteralInitializer(
	inferenceNode: TSESTree.Node,
): TSESTree.ObjectExpression | undefined {
	if (
		inferenceNode.type !== AST_NODE_TYPES.ObjectExpression
	) {
		const noLiteral: undefined = undefined;
		return noLiteral;
	}

	const parent: TSESTree.Node = inferenceNode.parent;
	if (
		parent.type !== AST_NODE_TYPES.VariableDeclarator
	) {
		const noLiteral: undefined = undefined;
		return noLiteral;
	}

	const objectLiteral: TSESTree.ObjectExpression = inferenceNode;
	return objectLiteral;
}

/**
 * Collect the property names of an object literal. Returns `undefined` when
 * the literal contains spread (`...other`) or computed (`[key]: value`)
 * properties, since their property sets are not statically knowable from the
 * AST alone.
 *
 * @param {TSESTree.ObjectExpression} objectLiteral - The object literal to inspect.
 * @returns {string[] | undefined} The property names, or `undefined` for spread/computed.
 */
function collectObjectLiteralPropertyNames(
	objectLiteral: TSESTree.ObjectExpression,
): string[] | undefined {
	const propertyNames: string[] = [];

	for (
		let propertyIndex: number = 0;
		propertyIndex < objectLiteral.properties.length;
		propertyIndex++
	) {
		const property: TSESTree.Property | TSESTree.SpreadElement = objectLiteral.properties[propertyIndex];

		if (
			property.type === AST_NODE_TYPES.SpreadElement
		) {
			const notStaticallyKnown: undefined = undefined;
			return notStaticallyKnown;
		}

		const propertyName: string | undefined = resolvePropertyName(
			property,
		);
		if (
			propertyName === undefined
		) {
			const notStaticallyKnown: undefined = undefined;
			return notStaticallyKnown;
		}

		propertyNames.push(propertyName);
	}

	return propertyNames;
}

/**
 * Resolve the name of an object literal property. Supports `Identifier`
 * keys (`a: 1`) and string-literal keys (`"a": 1`). Returns `undefined`
 * for computed keys (`[key]: value`) and any other non-identifier,
 * non-string-literal key.
 *
 * @param {TSESTree.Property} property - The object property to inspect.
 * @returns {string | undefined} The property name, or `undefined`.
 */
function resolvePropertyName(
	property: TSESTree.Property,
): string | undefined {
	if (
		property.computed === true
	) {
		const computedKey: undefined = undefined;
		return computedKey;
	}

	const key: TSESTree.PropertyNameNonComputed = property.key;

	if (
		key.type === AST_NODE_TYPES.Identifier
	) {
		const name: string = key.name;
		return name;
	}

	const keyName: string | undefined = resolveLiteralKeyName(
		key,
	);
	return keyName;
}

/**
 * Scan the current source file's top-level declarations for a
 * `TSInterfaceDeclaration` whose property names match the object literal's
 * property names exactly (same names, same count). The interface must be
 * declared in the same file and may be exported or non-exported (TypeScript
 * allows referencing same-file interfaces regardless of export). Interfaces
 * declared before the variable are preferred; when multiple match, the first
 * match in source order is returned.
 *
 * @param {object} params - The parameters object.
 * @param {Readonly<TSESLint.RuleContext<string, unknown[]>>} params.context - The ESLint rule context.
 * @param {TSESTree.Node} params.inferenceNode - The inference node (for position comparison).
 * @param {ParserServicesWithTypeInformation} params.services - The parser services with type info.
 * @param {string[]} params.objectPropertyNames - The object literal's property names.
 * @returns {string | undefined} The matching interface name, or `undefined`.
 */
function findMatchingInterfaceName(
	params: {
		context: Readonly<TSESLint.RuleContext<string, unknown[]>>;
		inferenceNode: TSESTree.Node;
		services: ParserServicesWithTypeInformation;
		objectPropertyNames: string[];
	},
): string | undefined {
	const {
		context,
		inferenceNode,
		services,
		objectPropertyNames,
	}: {
		context: Readonly<TSESLint.RuleContext<string, unknown[]>>;
		inferenceNode: TSESTree.Node;
		services: ParserServicesWithTypeInformation;
		objectPropertyNames: string[];
	} = params;

	const programNode: TSESTree.Program = context.sourceCode.ast;
	const body: TSESTree.ProgramStatement[] = programNode.body;

	const objectNameSet: Set<string> = new Set<string>(objectPropertyNames);
	const objectPropertyCount: number = objectPropertyNames.length;

	for (
		let statementIndex: number = 0;
		statementIndex < body.length;
		statementIndex++
	) {
		const statement: TSESTree.ProgramStatement = body[statementIndex];

		const interfaceDecl: TSESTree.TSInterfaceDeclaration | undefined = resolveInterfaceDeclaration(
			statement,
		);
		if (
			interfaceDecl === undefined
		) {
			continue;
		}

		const interfaceName: string | undefined = resolveInterfaceName(
			interfaceDecl,
		);
		if (
			interfaceName === undefined
		) {
			continue;
		}

		const interfacePropertyNames: string[] | undefined = collectInterfacePropertyNames(
			interfaceDecl,
		);
		if (
			interfacePropertyNames === undefined
		) {
			continue;
		}

		if (
			interfacePropertyNames.length !== objectPropertyCount
		) {
			continue;
		}

		const isExactMatch: boolean = isPropertyNameSetExactMatch({
			objectNameSet,
			interfacePropertyNames,
		});
		if (
			isExactMatch === false
		) {
			continue;
		}

		const isReferenceable: boolean = isInterfaceReferenceableFromNode({
			interfaceDecl,
			inferenceNode,
			services,
		});
		if (
			isReferenceable === false
		) {
			continue;
		}

		return interfaceName;
	}

	const noMatch: undefined = undefined;
	return noMatch;
}

/**
 * Resolve a `TSInterfaceDeclaration` from a top-level program statement.
 * Handles both direct interface declarations and exported interfaces wrapped
 * in an `ExportNamedDeclaration` node. Returns `undefined` when the statement
 * is not an interface declaration (directly or via export).
 *
 * @param {TSESTree.ProgramStatement} statement - The top-level program statement.
 * @returns {TSESTree.TSInterfaceDeclaration | undefined} The interface declaration, or `undefined`.
 */
function resolveInterfaceDeclaration(
	statement: TSESTree.ProgramStatement,
): TSESTree.TSInterfaceDeclaration | undefined {
	if (
		statement.type === AST_NODE_TYPES.TSInterfaceDeclaration
	) {
		const direct: TSESTree.TSInterfaceDeclaration = statement;
		return direct;
	}

	if (
		statement.type === AST_NODE_TYPES.ExportNamedDeclaration
	) {
		const declaration: TSESTree.NamedExportDeclarations | null = statement.declaration;
		if (
			declaration !== null
			&& declaration.type === AST_NODE_TYPES.TSInterfaceDeclaration
		) {
			const exported: TSESTree.TSInterfaceDeclaration = declaration;
			return exported;
		}
	}

	const noInterface: undefined = undefined;
	return noInterface;
}

/**
 * Resolve the name of a `TSInterfaceDeclaration` from its `id` identifier.
 * Returns `undefined` when the declaration has no name (e.g. an anonymous
 * interface, which is not valid TypeScript but is defended against).
 *
 * @param {TSESTree.TSInterfaceDeclaration} interfaceDecl - The interface declaration.
 * @returns {string | undefined} The interface name, or `undefined`.
 */
function resolveInterfaceName(
	interfaceDecl: TSESTree.TSInterfaceDeclaration,
): string | undefined {
	const id: TSESTree.Identifier = interfaceDecl.id;
	const name: string = id.name;
	return name;
}

/**
 * Collect the property names of a `TSInterfaceDeclaration`. Iterates the
 * `TSInterfaceBody` members and extracts the name of each
 * `TSPropertySignature`. Returns `undefined` when the interface contains
 * non-property-signature members (e.g. `TSMethodSignature`,
 * `TSIndexSignature`) that would make a name-only structural comparison
 * unsound.
 *
 * @param {TSESTree.TSInterfaceDeclaration} interfaceDecl - The interface declaration.
 * @returns {string[] | undefined} The property names, or `undefined` when the body has non-property members.
 */
function collectInterfacePropertyNames(
	interfaceDecl: TSESTree.TSInterfaceDeclaration,
): string[] | undefined {
	const bodyMembers: TSESTree.TypeElement[] = interfaceDecl.body.body;
	const propertyNames: string[] = [];

	for (
		let memberIndex: number = 0;
		memberIndex < bodyMembers.length;
		memberIndex++
	) {
		const member: TSESTree.TypeElement = bodyMembers[memberIndex];

		if (
			member.type !== AST_NODE_TYPES.TSPropertySignature
		) {
			const hasNonPropertyMember: undefined = undefined;
			return hasNonPropertyMember;
		}

		const propertySignature: TSESTree.TSPropertySignature = member;
		const propertyName: string | undefined = resolvePropertySignatureName(
			propertySignature,
		);
		if (
			propertyName === undefined
		) {
			const notStaticallyKnown: undefined = undefined;
			return notStaticallyKnown;
		}

		propertyNames.push(propertyName);
	}

	return propertyNames;
}

/**
 * Resolve the name of a `TSPropertySignature` key. Supports `Identifier`
 * keys and string-literal keys. Returns `undefined` for computed keys and
 * any other non-identifier, non-string-literal key.
 *
 * @param {TSESTree.TSPropertySignature} propertySignature - The property signature.
 * @returns {string | undefined} The property name, or `undefined`.
 */
function resolvePropertySignatureName(
	propertySignature: TSESTree.TSPropertySignature,
): string | undefined {
	if (
		propertySignature.computed === true
	) {
		const computedKey: undefined = undefined;
		return computedKey;
	}

	const key: TSESTree.PropertyNameNonComputed = propertySignature.key;

	if (
		key.type === AST_NODE_TYPES.Identifier
	) {
		const name: string = key.name;
		return name;
	}

	const keyName: string | undefined = resolveLiteralKeyName(
		key,
	);
	return keyName;
}

/**
 * Resolve the string name from a non-computed literal key (`NumberLiteral` or
 * `StringLiteral`). Returns the string value when the key is a `StringLiteral`;
 * returns `undefined` for `NumberLiteral` keys (numeric property names are not
 * relevant for same-file interface matching, which targets string-named
 * properties).
 *
 * @param {TSESTree.NumberLiteral | TSESTree.StringLiteral} key - The literal key.
 * @returns {string | undefined} The string value, or `undefined` for non-string literals.
 */
function resolveLiteralKeyName(
	key: TSESTree.NumberLiteral | TSESTree.StringLiteral,
): string | undefined {
	const literalValue: number | string = key.value;
	if (
		typeof literalValue === "string"
	) {
		const name: string = literalValue;
		return name;
	}

	const nonStringKey: undefined = undefined;
	return nonStringKey;
}

/**
 * Check whether a set of object-literal property names exactly matches a
 * list of interface property names. The count must already be equal; this
 * helper verifies every interface name is present in the object's name set.
 *
 * @param {object} params - The parameters object.
 * @param {Set<string>} params.objectNameSet - The object literal's property names as a set.
 * @param {string[]} params.interfacePropertyNames - The interface's property names.
 * @returns {boolean} `true` when every interface name is in the object's name set.
 */
function isPropertyNameSetExactMatch(
	params: {
		objectNameSet: Set<string>;
		interfacePropertyNames: string[];
	},
): boolean {
	const {
		objectNameSet,
		interfacePropertyNames,
	}: {
		objectNameSet: Set<string>;
		interfacePropertyNames: string[];
	} = params;

	for (
		let nameIndex: number = 0;
		nameIndex < interfacePropertyNames.length;
		nameIndex++
	) {
		const interfacePropertyName: string = interfacePropertyNames[nameIndex];
		if (
			objectNameSet.has(interfacePropertyName) === false
		) {
			const notExact: boolean = false;
			return notExact;
		}
	}

	const exactMatch: boolean = true;
	return exactMatch;
}

/**
 * Verify that the interface is referenceable from the inference node's
 * location. TypeScript hoists interfaces, so a same-file interface is
 * referenceable regardless of whether it is declared before or after the
 * variable. The check confirms the interface's declaration node is in the
 * same source file as the inference node (it always is when iterating
 * `context.sourceCode.ast.body`, but this guards against any future
 * cross-file body iteration). Non-exported same-file interfaces are
 * referenceable; the check does not require export.
 *
 * @param {object} params - The parameters object.
 * @param {TSESTree.TSInterfaceDeclaration} params.interfaceDecl - The interface declaration.
 * @param {TSESTree.Node} params.inferenceNode - The inference node.
 * @param {ParserServicesWithTypeInformation} params.services - The parser services with type info.
 * @returns {boolean} `true` when the interface is referenceable from the node.
 */
function isInterfaceReferenceableFromNode(
	params: {
		interfaceDecl: TSESTree.TSInterfaceDeclaration;
		inferenceNode: TSESTree.Node;
		services: ParserServicesWithTypeInformation;
	},
): boolean {
	const {
		interfaceDecl,
		inferenceNode,
		services,
	}: {
		interfaceDecl: TSESTree.TSInterfaceDeclaration;
		inferenceNode: TSESTree.Node;
		services: ParserServicesWithTypeInformation;
	} = params;

	const tsInterfaceNode: ts.Node = services.esTreeNodeToTSNodeMap.get(interfaceDecl);
	const tsInferenceNode: ts.Node = services.esTreeNodeToTSNodeMap.get(inferenceNode);
	const interfaceFile: string = tsInterfaceNode.getSourceFile().fileName;
	const inferenceFile: string = tsInferenceNode.getSourceFile().fileName;

	const sameFile: boolean = interfaceFile === inferenceFile;
	return sameFile;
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

	let resolvedObjectSymbol: ts.Symbol | undefined = objectSymbol;

	if (
		resolvedObjectSymbol === undefined
	) {
		const unionSymbol: ts.Symbol | undefined = resolveObjectSymbolFromUnion({
			objectType,
		});
		resolvedObjectSymbol = unionSymbol;
	}

	if (
		resolvedObjectSymbol === undefined
	) {
		const resultType: ts.Type = services.getTypeAtLocation(memberExpr);
		const resultSymbol: ts.Symbol | undefined = resolveResultTypeSymbol({
			resultType,
		});
		if (
			resultSymbol !== undefined
		) {
			const resultName: string = resultSymbol.name;
			if (
				resultName.length <= MAX_INFERRED_TYPE_LENGTH
			) {
				return resultName;
			}
		}
		const noShortening: undefined = undefined;
		return noShortening;
	}

	const resolvedSymbol: ts.Symbol = resolveAliasedSymbol({
		symbol: resolvedObjectSymbol,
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
 * When the object type of a member expression is a union (e.g.
 * `Article | null`), `objectType.getSymbol()` returns `undefined` because a
 * union has no single symbol. This helper iterates the union's constituents
 * and returns the symbol of the first non-null, non-undefined constituent
 * (e.g. `Article`), enabling the `SymbolName["prop"]` indexed-access form.
 *
 * @param {ResolveObjectSymbolFromUnionParams} params - The parameters object.
 * @param {ts.Type} params.objectType - The object type to inspect (may be a union).
 * @returns {ts.Symbol | undefined} The non-null constituent's symbol, or `undefined`.
 */
function resolveObjectSymbolFromUnion(
	params: ResolveObjectSymbolFromUnionParams,
): ts.Symbol | undefined {
	const {
		objectType,
	}: ResolveObjectSymbolFromUnionParams = params;

	const constituentSymbol: ts.Symbol | undefined = resolveNonNullConstituentSymbol(
		objectType,
	);
	return constituentSymbol;
}

/**
 * When the object symbol cannot be resolved (even after union-constituent
 * inspection), fall back to the result type of the member expression itself.
 * The result type may carry a named `aliasSymbol` (e.g. `BuilderData`) that
 * gives a short named form. When the result type is a union (e.g.
 * `BuilderData | undefined`), the `undefined` constituent is stripped and the
 * remaining constituent's symbol is checked.
 *
 * @param {ResolveResultTypeSymbolParams} params - The parameters object.
 * @param {ts.Type} params.resultType - The result type of the member expression.
 * @returns {ts.Symbol | undefined} The result type's named symbol, or `undefined`.
 */
function resolveResultTypeSymbol(
	params: ResolveResultTypeSymbolParams,
): ts.Symbol | undefined {
	const {
		resultType,
	}: ResolveResultTypeSymbolParams = params;

	const directSymbol: ts.Symbol | undefined = (
		resultType.aliasSymbol
		?? resultType.getSymbol()
	);
	if (
		directSymbol !== undefined
	) {
		return directSymbol;
	}

	const constituentSymbol: ts.Symbol | undefined = resolveNonNullConstituentSymbol(
		resultType,
	);
	return constituentSymbol;
}

/**
 * Iterate the constituents of a union type and return the symbol
 * (`aliasSymbol ?? getSymbol()`) of the first non-null, non-undefined
 * constituent. Returns `undefined` when the type is not a union or when no
 * non-null constituent carries a named symbol. Shared by
 * `resolveObjectSymbolFromUnion` (object-type fallback) and
 * `resolveResultTypeSymbol` (result-type fallback) to avoid duplicating the
 * union-walking logic.
 *
 * @param {ts.Type} type - The type to inspect (may be a union).
 * @returns {ts.Symbol | undefined} The non-null constituent's symbol, or `undefined`.
 */
function resolveNonNullConstituentSymbol(
	type: ts.Type,
): ts.Symbol | undefined {
	const isUnion: boolean = (type.flags & ts.TypeFlags.Union) !== 0;
	if (
		isUnion === false
	) {
		const noSymbol: undefined = undefined;
		return noSymbol;
	}

	const unionType: ts.UnionType = type as ts.UnionType;
	const constituents: readonly ts.Type[] = unionType.types;

	for (
		let constituentIndex: number = 0;
		constituentIndex < constituents.length;
		constituentIndex++
	) {
		const constituent: ts.Type = constituents[constituentIndex];
		const isUndefined: boolean = constituent.flags === ts.TypeFlags.Undefined;
		const isNull: boolean = (constituent.flags & ts.TypeFlags.Null) !== 0;
		if (
			isUndefined
			|| isNull
		) {
			continue;
		}

		const constituentSymbol: ts.Symbol | undefined = (
			constituent.aliasSymbol
			?? constituent.getSymbol()
		);
		if (
			constituentSymbol !== undefined
		) {
			return constituentSymbol;
		}
	}

	const noSymbol: undefined = undefined;
	return noSymbol;
}

/**
 * Produce a shorter type annotation for a computed `MemberExpression`
 * (element access, e.g. `arr[i]`). Two resolution strategies are tried in
 * order, and the first one that yields a type text within
 * `MAX_INFERRED_TYPE_LENGTH` is returned:
 *
 * 1. Compiler-API path (`resolveElementTypeFromChecker`): asks the type
 *    checker for the array's element type via `getTypeArguments` or
 *    `getNumberIndexType`, then renders it with alias-preserving flags. This
 *    handles destructured bindings, parameters, and property accesses where
 *    no source annotation exists on the binding itself.
 * 2. Source-annotation path (`resolveElementTypeFromAnnotation`): finds the
 *    array's declared type annotation text (directly on the variable, on the
 *    parameter, or on the interface property backing a destructured binding),
 *    then forms the element type text by stripping a trailing `[]` or by
 *    appending `[number]`. This preserves named aliases like `OutlineSection`
 *    that the compiler expands to structural forms.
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

	const checkerText: string | undefined = resolveElementTypeFromChecker({
		tsArrayNode,
		checker,
	});
	if (
		checkerText !== undefined
		&& checkerText.length <= MAX_INFERRED_TYPE_LENGTH
	) {
		return checkerText;
	}

	const annotationText: string | undefined = resolveElementTypeFromAnnotation({
		tsArrayNode,
		checker,
	});
	if (
		annotationText !== undefined
		&& annotationText.length <= MAX_INFERRED_TYPE_LENGTH
	) {
		return annotationText;
	}

	const noShortening: undefined = undefined;
	return noShortening;
}

/**
 * Resolve the element type text of an array via the TypeScript compiler API.
 * Uses `checker.getTypeAtLocation` to get the array's type, then
 * `checker.getTypeArguments` for `T[]`/`Array<T>`/`ReadonlyArray<T>` or
 * `type.getNumberIndexType()` for index-signature arrays. The element type is
 * rendered with `NoTruncation | UseAliasDefinedOutsideCurrentScope` so named
 * aliases are preserved when the compiler can keep them.
 *
 * Returns `undefined` when the array type has no resolvable element type
 * (e.g. it is not an object type, or neither type-arguments nor a numeric
 * index signature are available).
 *
 * @param {object} params - The parameters object.
 * @param {ts.Node} params.tsArrayNode - The TypeScript identifier node of the array.
 * @param {ts.TypeChecker} params.checker - The TypeScript type checker.
 * @returns {string | undefined} The element type text, or `undefined`.
 */
function resolveElementTypeFromChecker(
	params: {
		tsArrayNode: ts.Node;
		checker: ts.TypeChecker;
	},
): string | undefined {
	const {
		tsArrayNode,
		checker,
	}: { tsArrayNode: ts.Node; checker: ts.TypeChecker; } = params;

	const arrayType: ts.Type = checker.getTypeAtLocation(tsArrayNode);
	const isObjectType: boolean = (arrayType.flags & ts.TypeFlags.Object) !== 0;
	if (
		isObjectType === false
	) {
		const noElementType: undefined = undefined;
		return noElementType;
	}

	let elementType: ts.Type | undefined;
	const isTypeReference: boolean = (
		(arrayType as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference
	) !== 0;
	if (
		isTypeReference
	) {
		const typeArguments: readonly ts.Type[] = checker.getTypeArguments(arrayType as ts.TypeReference);
		if (
			typeArguments.length > 0
		) {
			elementType = typeArguments[0];
		}
	}

	elementType ??= arrayType.getNumberIndexType();

	if (
		elementType === undefined
	) {
		const noElementType: undefined = undefined;
		return noElementType;
	}

	const formatFlags: ts.TypeFormatFlags = (
		ts.TypeFormatFlags.NoTruncation
		| ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope
	);
	const rawText: string = checker.typeToString(
		elementType,
		tsArrayNode,
		formatFlags,
	);
	const elementText: string = rawText.trim();

	return elementText;
}

/**
 * Resolve the element type text of an array from the source-code type
 * annotation of its declared binding. Finds the array identifier's value
 * declaration and extracts the annotation text, handling three declaration
 * shapes:
 *
 * - `VariableDeclaration` with an explicit `type` node (e.g.
 *   `const arr: T[] = ...`): reads `T[]` directly.
 * - `Parameter` with an explicit `type` node (e.g.
 *   `function f(arr: T[]) { ... }`): reads `T[]` directly.
 * - `BindingElement` (e.g. `const { arr } = params;`): traces the parent
 *   binding pattern's initializer to its declaration, looks up the matching
 *   property on the declared type, and reads the property's type annotation
 *   text (e.g. `OutlineSection[]` from `interface P { arr: OutlineSection[] }`).
 *
 * From the annotation text, the element type text is derived:
 * - If the text ends with `[]` (the `T[]` array suffix), the suffix is
 *   stripped to yield `T` directly (e.g. `OutlineSection[]` -> `OutlineSection`).
 * - Otherwise `[number]` is appended (e.g.
 *   `NonNullable<Article["builderData"]>["sections"]` ->
 *   `NonNullable<Article["builderData"]>["sections"][number]`).
 *
 * Returns `undefined` when no source annotation can be located.
 *
 * @param {object} params - The parameters object.
 * @param {ts.Node} params.tsArrayNode - The TypeScript identifier node of the array.
 * @param {ts.TypeChecker} params.checker - The TypeScript type checker.
 * @returns {string | undefined} The element type text, or `undefined`.
 */
function resolveElementTypeFromAnnotation(
	params: {
		tsArrayNode: ts.Node;
		checker: ts.TypeChecker;
	},
): string | undefined {
	const {
		tsArrayNode,
		checker,
	}: { tsArrayNode: ts.Node; checker: ts.TypeChecker; } = params;

	const arraySymbol: ts.Symbol | undefined = checker.getSymbolAtLocation(tsArrayNode);
	if (
		arraySymbol?.valueDeclaration === undefined
	) {
		const noAnnotation: undefined = undefined;
		return noAnnotation;
	}

	const arrayDecl: ts.Node = arraySymbol.valueDeclaration;
	const annotationText: string | undefined = resolveArrayAnnotationText({
		arrayDecl,
		bindingName: arraySymbol.name,
		checker,
	});

	if (
		annotationText === undefined
	) {
		const noAnnotation: undefined = undefined;
		return noAnnotation;
	}

	const elementText: string = deriveElementTextFromAnnotation(
		annotationText,
	);

	return elementText;
}

/**
 * Look up the source-code text of the array type annotation for a given
 * value declaration. Handles `VariableDeclaration`, `Parameter`, and
 * `BindingElement` (destructuring) declarations. For `BindingElement`,
 * traces the destructuring pattern's initializer to its declaration, then
 * looks up the property matching the binding name on the declared type.
 *
 * @param {object} params - The parameters object.
 * @param {ts.Node} params.arrayDecl - The value declaration of the array identifier.
 * @param {string} params.bindingName - The name of the binding (for property lookup).
 * @param {ts.TypeChecker} params.checker - The TypeScript type checker.
 * @returns {string | undefined} The annotation text, or `undefined`.
 */
function resolveArrayAnnotationText(
	params: {
		arrayDecl: ts.Node;
		bindingName: string;
		checker: ts.TypeChecker;
	},
): string | undefined {
	const {
		arrayDecl,
		bindingName,
		checker,
	}: { arrayDecl: ts.Node; bindingName: string; checker: ts.TypeChecker; } = params;

	if (
		ts.isVariableDeclaration(arrayDecl)
		&& arrayDecl.type !== undefined
	) {
		const sourceFile: ts.SourceFile = arrayDecl.getSourceFile();
		const text: string = arrayDecl.type.getText(sourceFile).trim();
		return text;
	}

	if (
		ts.isParameter(arrayDecl)
		&& arrayDecl.type !== undefined
	) {
		const sourceFile: ts.SourceFile = arrayDecl.getSourceFile();
		const text: string = arrayDecl.type.getText(sourceFile).trim();
		return text;
	}

	if (
		ts.isBindingElement(arrayDecl)
	) {
		const propertyText: string | undefined = resolveBindingElementPropertyType({
			bindingElement: arrayDecl,
			bindingName,
			checker,
		});
		return propertyText;
	}

	const noAnnotation: undefined = undefined;
	return noAnnotation;
}

/**
 * Trace a `BindingElement` (e.g. `const { arr } = params;`) back to the
 * property type annotation on the source object's declared type. Walks the
 * binding pattern's parent `VariableDeclaration`/`Parameter` to the
 * initializer identifier, resolves that identifier's symbol to its value
 * declaration, and looks up the named property on the declared type.
 *
 * @param {object} params - The parameters object.
 * @param {ts.BindingElement} params.bindingElement - The binding element.
 * @param {string} params.bindingName - The property name to look up.
 * @param {ts.TypeChecker} params.checker - The TypeScript type checker.
 * @returns {string | undefined} The property's type annotation text, or `undefined`.
 */
function resolveBindingElementPropertyType(
	params: {
		bindingElement: ts.BindingElement;
		bindingName: string;
		checker: ts.TypeChecker;
	},
): string | undefined {
	const {
		bindingElement,
		bindingName,
		checker,
	}: { bindingElement: ts.BindingElement; bindingName: string; checker: ts.TypeChecker; } = params;

	const parentPattern: ts.Node = bindingElement.parent;
	const patternOwner: ts.Node = parentPattern.parent;
	const initializer: ts.Expression | undefined = resolvePatternInitializer(patternOwner);
	if (
		initializer === undefined
		|| !ts.isIdentifier(initializer)
	) {
		const noProperty: undefined = undefined;
		return noProperty;
	}

	const initSymbol: ts.Symbol | undefined = checker.getSymbolAtLocation(initializer);
	if (
		initSymbol?.valueDeclaration === undefined
	) {
		const noProperty: undefined = undefined;
		return noProperty;
	}

	const initDecl: ts.Declaration = initSymbol.valueDeclaration;
	const declaredType: ts.Type | undefined = resolveDeclaredType({
		declaration: initDecl,
		checker,
	});
	if (
		declaredType === undefined
	) {
		const noProperty: undefined = undefined;
		return noProperty;
	}

	const propertyText: string | undefined = resolvePropertyTypeTextByName({
		declaredType,
		propertyName: bindingName,
	});

	return propertyText;
}

/**
 * Look up a named property's type annotation text on a declared object type.
 * Reads the source-code text of the property's type node so named aliases
 * are preserved verbatim (e.g. `OutlineSection[]` rather than the
 * compiler-expanded structural form).
 *
 * @param {object} params - The parameters object.
 * @param {ts.Type} params.declaredType - The object type to inspect.
 * @param {string} params.propertyName - The property name to look up.
 * @returns {string | undefined} The property's type annotation text, or `undefined`.
 */
function resolvePropertyTypeTextByName(
	params: {
		declaredType: ts.Type;
		propertyName: string;
	},
): string | undefined {
	const {
		declaredType,
		propertyName,
	}: { declaredType: ts.Type; propertyName: string; } = params;

	const declaredSymbol: ts.Symbol | undefined = declaredType.getSymbol();
	if (
		declaredSymbol?.members === undefined
	) {
		const noProperty: undefined = undefined;
		return noProperty;
	}

	const propertySymbol: ts.Symbol | undefined = declaredSymbol.members.get(propertyName as ts.__String);
	if (
		propertySymbol?.declarations === undefined
		|| propertySymbol.declarations.length === 0
	) {
		const noProperty: undefined = undefined;
		return noProperty;
	}

	const propertyDecl: ts.Declaration = propertySymbol.declarations[0];
	if (
		!ts.isPropertySignature(propertyDecl)
		|| propertyDecl.type === undefined
	) {
		const noProperty: undefined = undefined;
		return noProperty;
	}

	const sourceFile: ts.SourceFile = propertyDecl.getSourceFile();
	const text: string = propertyDecl.type.getText(sourceFile).trim();

	return text;
}

/**
 * Resolve the initializer expression of a `VariableDeclaration` or
 * `Parameter` that owns a binding pattern. Returns `undefined` for any
 * other node kind.
 *
 * @param {ts.Node} owner - The declaration owning the binding pattern.
 * @returns {ts.Expression | undefined} The initializer expression, or `undefined`.
 */
function resolvePatternInitializer(
	owner: ts.Node,
): ts.Expression | undefined {
	if (
		ts.isVariableDeclaration(owner)
	) {
		const varInitializer: ts.Expression | undefined = owner.initializer;
		return varInitializer;
	}

	if (
		ts.isParameter(owner)
	) {
		const paramInitializer: ts.Expression | undefined = owner.initializer;
		return paramInitializer;
	}

	const noInitializer: undefined = undefined;
	return noInitializer;
}

/**
 * Resolve the declared type of a `VariableDeclaration` or `Parameter`
 * from its explicit type annotation. Returns `undefined` when the
 * declaration has no type annotation (e.g. an inferred variable).
 *
 * @param {object} params - The parameters object.
 * @param {ts.Declaration} params.declaration - The declaration to inspect.
 * @param {ts.TypeChecker} params.checker - The TypeScript type checker.
 * @returns {ts.Type | undefined} The declared type, or `undefined`.
 */
function resolveDeclaredType(
	params: {
		declaration: ts.Declaration;
		checker: ts.TypeChecker;
	},
): ts.Type | undefined {
	const {
		declaration,
		checker,
	}: { declaration: ts.Declaration; checker: ts.TypeChecker; } = params;

	const typeNode: ts.TypeNode | undefined = resolveDeclarationTypeNode(
		declaration,
	);

	if (
		typeNode === undefined
	) {
		const noType: undefined = undefined;
		return noType;
	}

	const declaredType: ts.Type = checker.getTypeFromTypeNode(typeNode);

	return declaredType;
}

/**
 * Extract the explicit type annotation node from a `VariableDeclaration` or
 * `Parameter`. Returns `undefined` for any other declaration kind or when
 * the declaration has no type annotation.
 *
 * @param {ts.Declaration} declaration - The declaration to inspect.
 * @returns {ts.TypeNode | undefined} The type node, or `undefined`.
 */
function resolveDeclarationTypeNode(
	declaration: ts.Declaration,
): ts.TypeNode | undefined {
	if (
		ts.isVariableDeclaration(declaration)
		|| ts.isParameter(declaration)
	) {
		const typeNode: ts.TypeNode | undefined = declaration.type;
		return typeNode;
	}

	const noTypeNode: undefined = undefined;
	return noTypeNode;
}

/**
 * Derive the element type text from an array annotation text. When the
 * annotation ends with the `T[]` array suffix, the suffix is stripped to
 * yield `T` directly (e.g. `OutlineSection[]` -> `OutlineSection`). For
 * any other shape (e.g. `NonNullable<...>["sections"]` or `Array<T>`),
 * `[number]` is appended to index into the array type (e.g.
 * `NonNullable<...>["sections"][number]`).
 *
 * @param {string} annotationText - The full array type annotation text.
 * @returns {string} The element type text.
 */
function deriveElementTextFromAnnotation(
	annotationText: string,
): string {
	const ARRAY_SUFFIX: string = "[]";
	const hasArraySuffix: boolean = annotationText.endsWith(ARRAY_SUFFIX);

	if (
		hasArraySuffix
	) {
		const baseText: string = annotationText.slice(
			0,
			annotationText.length - ARRAY_SUFFIX.length,
		);
		return baseText;
	}

	const indexedText: string = `${annotationText}[number]`;

	return indexedText;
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
	shortenViaAliasSymbol,
	shortenViaSameFileInterface,
	widenLiteralTypeAnnotation,
	qualifyKnownGlobalType,
	typeContainsError,
};
