export interface Article {
	id: number;
	title: string;
	slug: string;
	builderData?: {
		ideas?: {
			title?: string | null;
			summary?: string | null;
			marketGap?: string | null;
			id?: string | null;
		}[];
		selectedIdeaIndex?: number | null;
		research?: {
			researchQuery?: string | null;
			content?: string | null;
			sources?: {
				title?: string | null;
				url?: string | null;
				id?: string | null;
			}[];
		};
		outline?: {
			sections?: {
				heading?: string | null;
				subheadings?: {
					subheading?: string | null;
					id?: string | null;
				}[];
				keyPoints?: {
					point?: string | null;
					id?: string | null;
				}[];
				id?: string | null;
			}[] | null;
		};
		sections?: {
			heading?: string | null;
			subheadings?: {
				subheading?: string | null;
				id?: string | null;
			}[];
			keyPoints?: {
				point?: string | null;
				id?: string | null;
			}[];
			contentBlocks?: {
				block?: string | null;
				id?: string | null;
			}[];
			humanizedBlocks?: {
				block?: string | null;
				id?: string | null;
			}[];
			image?: number | null;
			image_display?: ("right" | "left" | "above" | "below") | null;
			id?: string | null;
		}[];
	};
}

export interface Category {
	id: number;
	name: string;
	slug: string;
}

export interface Tag {
	id: number;
	label: string;
}
