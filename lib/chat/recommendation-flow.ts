export const RECOMMENDATION_BUDGET_PENDING_MARKER = "[[LNR_RECOMMENDATION_BUDGET_PENDING]]";

const RECOMMENDATION_REQUEST = /\b(?:recommend(?:ation|ations|ed)?|suggest(?:ion|ions|ed)?|what should i (?:get|buy)|which (?:one|product|frame|frameset|bike|helmet) (?:should i get|is best)|what(?:'s| is) the best)\b/i;
const BUDGET_PREFERENCE = /\b(?:budget|price range|cheap(?:est)?|affordable|budget-friendly|inexpensive|not too expensive|no budget|any budget|no limit)\b|(?:₱|PHP)\s*[\d,]+|\b(?:under|below|less than|up to|within|around|about|between|spend(?:ing)?|maximum|max|at most|no more than)\s*(?:₱|PHP)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|thousand)?\b|\b\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|php|pesos?)\b/i;
const FLEXIBLE_PREFERENCE = /\b(?:anything|any[ -]?thing|whatever|surprise me|up to you|you decide|no preference|no limit|any budget|any price|doesn't matter|does not matter|not sure|flexible)\b/i;

export function isRecommendationRequest(question: string): boolean {
  return RECOMMENDATION_REQUEST.test(question);
}

export function hasBudgetPreference(text: string): boolean {
  return BUDGET_PREFERENCE.test(text);
}

export function hasFlexiblePreference(text: string): boolean {
  return FLEXIBLE_PREFERENCE.test(text);
}

export function shouldAskForRecommendationBudget(
  question: string,
  conversationText: string,
  clarificationAlreadyAsked = false,
): boolean {
  return isRecommendationRequest(question)
    && !hasBudgetPreference(conversationText)
    && !hasFlexiblePreference(question)
    && !clarificationAlreadyAsked;
}
