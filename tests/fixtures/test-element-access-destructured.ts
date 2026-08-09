import type { Article } from "@/payload-types";

export type OutlineSection = NonNullable<
	NonNullable<NonNullable<Article["builderData"]>["outline"]>["sections"]
>[number];

export type SectionData = NonNullable<NonNullable<Article["builderData"]>["sections"]>[number];

export interface ComputeAllVisibleSectionsParams {
	outlineSections: OutlineSection[];
	sectionsArray: SectionData[];
}

export function computeAllVisibleSections(
	params: ComputeAllVisibleSectionsParams,
): OutlineSection[] {
	const {
		outlineSections,
	} = params;

	const outlineSection = outlineSections[0];
	return [outlineSection];
}
