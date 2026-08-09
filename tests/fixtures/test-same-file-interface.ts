export interface TestData {
	firstReferenceHeading: string;
	secondFallbackHref: string;
	thirdExternalRel: string;
	fourthExternalTarget: string;
	fifthEmptyAltText: string;
}

export const TEST_DATA = {
	firstReferenceHeading: "References",
	secondFallbackHref: "#",
	thirdExternalRel: "noopener noreferrer",
	fourthExternalTarget: "_blank",
	fifthEmptyAltText: "",
};
