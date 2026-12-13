import { ApiError } from "../api/client";

/**
 * What went wrong with an AI designer request, in plain words for the person using it, with
 * the technical detail kept for a "details" fold: the local model not running (the API's 503),
 * the server not answering, or a model whose drafts never passed the plan checks.
 */

export interface AiProblem {
  message: string;
  /** The plan checks the model's last draft failed, when that's what happened. */
  errors?: string[];
  details?: string;
}

export const PROMPT_HINT =
  "Describe the building first, for example “2 bedrooms, open kitchen facing south, a mudroom by the north door”.";

export function aiProblem(err: unknown): AiProblem {
  if (
    err instanceof ApiError &&
    typeof err.detail === "object" &&
    err.detail &&
    "errors" in err.detail
  ) {
    const d = err.detail as { message: string; errors: string[] };
    return { message: d.message, errors: d.errors };
  }
  if (err instanceof ApiError && err.status === 503) {
    return {
      message:
        "The AI designer needs a local AI model running on this computer, and it isn't running right now. You can still draw and edit the plan by hand below. To use the AI designer, start Ollama on this computer and try again.",
      details: String(err.detail),
    };
  }
  if (err instanceof ApiError) {
    return {
      message: "The AI designer couldn't finish this request.",
      details: `${err.status}: ${typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail)}`,
    };
  }
  return {
    message: "Couldn't reach Havenland's server. Check that it's running, then try again.",
    details: String(err),
  };
}
