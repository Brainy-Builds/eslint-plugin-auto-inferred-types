import type { Article } from "@/payload-types";

export type IdeasArray = NonNullable<NonNullable<Article["builderData"]>["ideas"]>;

export interface ArticleWorkflowDataReturn {
	id: string | number | null | undefined;
	ideas: IdeasArray;
	research: NonNullable<Article["builderData"]>["research"] | null | undefined;
	outline: NonNullable<Article["builderData"]>["outline"] | null | undefined;
	intro: NonNullable<Article["builderData"]>["intro"] | null | undefined;
	sections: NonNullable<NonNullable<Article["builderData"]>["sections"]>;
	builderData: NonNullable<Article["builderData"]> | undefined;
	selectedIdeaIndex: number | null | undefined;
	setSelectedIdeaIndex: (value: number | undefined) => void;
}

export interface ResearchUtilitiesReturn {
	handleResearch: () => Promise<void>;
}
