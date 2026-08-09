import type { Article } from "@/payload-types";

export function processUnionData(article: Article | null) {
	const builderData = article?.builderData;
	return builderData;
}
