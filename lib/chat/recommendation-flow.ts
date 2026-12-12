export const RECOMMENDATION_BUDGET_PENDING_MARKER = "[[LNR_RECOMMENDATION_BUDGET_PENDING]]";

const RECOMMENDATION_REQUEST = /\b(?:recommend(?:ation|ations|ed)?|suggest(?:ion|ions|ed)?|what should i (?:get|buy)|what (?:frame|frameset|bike|helmet|fork|wheel|tire|tyre) should i (?:get|buy|choose)|which (?:one|product|frame|frameset|bike|helmet) (?:should i (?:get|buy|choose)|is best)|what(?:'s| is) (?:a good|the best)|best (?:frame|frameset|bike|helmet|fork|wheel|tire|tyre))\b/i;
const BUDGET_PREFERENCE = /\b(?:cheap(?:est)?|affordable|budget-friendly|inexpensive|not too expensive|unlimited budget|budget is flexible|flexible budget)\b|(?:₱|PHP|\$)\s*[\d,]+|\b(?:budget|price range)\s*(?:is|of|around|about|:)?\s*(?:₱|PHP)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|thousand)?\b|\b(?:under|below|less than|up to|within|around|about|between|spend(?:ing)?|maximum|max|at most|no more than)\s*(?:₱|PHP)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|thousand)?\b|\b\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|php|pesos?)\b/i;
const FLEXIBLE_PREFERENCE = /\b(?:anything|anyting|any[ -]?thing|whatever|surprise me|up to you|you decide|no preference|no budget|no limit|any budget|any price|doesn't matter|does not matter)\b/i;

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
