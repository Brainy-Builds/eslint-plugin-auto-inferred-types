export function make() {
	const item = createGlobalArticle();
	return item;
}

function createGlobalArticle(): GlobalArticle {
	return { id: 1, title: "t", slug: "s" };
}
