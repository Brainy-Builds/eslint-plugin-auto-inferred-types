import type { Article } from "@/payload-types";

export function processSections(article: Article) {
	const existingSections: NonNullable<Article["builderData"]>["sections"] = article.builderData?.sections ?? [];
	const section = existingSections[0];
	return section;
}
