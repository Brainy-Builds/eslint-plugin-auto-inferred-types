import type { Article } from "@/payload-types";

export interface ProcessParams {
	title: string;
	article: Article;
	count: number;
}

export function processArticles(params: ProcessParams) {
	const {
		title,
		article,
		count,
	} = params;
	return { title, article, count };
}
