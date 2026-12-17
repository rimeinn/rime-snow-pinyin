export function samecolContract(capacity: "21x21" | "21x26") {
	const c21 = capacity === "21x21";
	return {
		capacity,
		toneRows: c21
			? { "1": 2, "2": 1, "3": 1, "4": 0, "5": 2 }
			: { "1": 2, "2": 0, "3": 0, "4": 1, "5": 2 },
		shapeKeysByMeaning: c21 ? "avuio" : "aeuio",
		toneKeysByTone: c21 ? "ivuao" : "ieuao",
		wordAuxiliaryOrder: c21
			? { word2: "21", word3: "231", word4: "14" }
			: { word2: "21", word3: "12", word4: "23" },
	};
}
