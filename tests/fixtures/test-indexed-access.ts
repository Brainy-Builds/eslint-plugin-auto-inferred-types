import type { Article } from "@/payload-types";

export function processBuilderData(article: Article) {
	const builderData = article.builderData;
	return builderData;
}
