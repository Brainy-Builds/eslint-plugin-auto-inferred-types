import { Article } from "./payload-types";

export function makeArticle(): Article {
	return { id: 1, title: "t", slug: "s" };
}

export function consume() {
	const item = makeArticle();
	return item;
}
