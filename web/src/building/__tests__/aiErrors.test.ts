import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { aiProblem } from "../aiErrors";

describe("AI designer problems, in plain words", () => {
  it("explains a missing local model without jargon, keeping the detail aside", () => {
    const p = aiProblem(
      new ApiError(
        "503",
        503,
        "Ollama isn't reachable at http://127.0.0.1:11434. Start it with `ollama serve`.",
      ),
    );
    expect(p.message).toMatch(/^The AI designer needs a local AI model running on this computer/);
    expect(p.message).not.toMatch(/127\.0\.0\.1|ollama serve/);
    expect(p.details).toMatch(/ollama serve/);
  });

  it("passes on the plan checks a model's drafts failed", () => {
    const p = aiProblem(
      new ApiError("422", 422, { message: "No valid plan", errors: ["Bath overlaps Hall"] }),
    );
    expect(p).toEqual({ message: "No valid plan", errors: ["Bath overlaps Hall"] });
  });

  it("says when the server can't be reached", () => {
    const p = aiProblem(new TypeError("Failed to fetch"));
    expect(p.message).toMatch(/Couldn't reach Havenland's server/);
    expect(p.details).toBe("TypeError: Failed to fetch");
  });
});
