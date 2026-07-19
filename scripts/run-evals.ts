import { loadActiveEvalCases } from "@/lib/evals/eval-case-loader";
import { runRuleReviewEvalCase } from "@/lib/evals/eval-runner";
import {
  createEvalRun,
  saveEvalRunResult,
  completeEvalRun,
} from "@/lib/evals/save-eval-results";
import {
  getConfiguredAIProvider,
  getCodexAppServerModel,
  getOpenAIModel,
  getGeminiModel,
} from "@/lib/ai/model-config";
import { RULE_REVIEW_PROMPT_VERSION } from "@/features/rules/prompts/rule-review-prompt";

function getModel() {
  const provider = getConfiguredAIProvider();

  if (provider === "openai") {
    return getOpenAIModel();
  }

  if (provider === "gemini") {
    return getGeminiModel();
  }

  if (provider === "codex-app-server") {
    return getCodexAppServerModel();
  }

  return "mock-model";
}

function getArgValue(name: string) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

async function main() {
  const taskType = "rule_review";
  const promptVersion =
    getArgValue("prompt-version") ?? RULE_REVIEW_PROMPT_VERSION;

  const cases = await loadActiveEvalCases({
    taskType,
  });

  if (cases.length === 0) {
    throw new Error(
      `No active eval cases found for task_type=${taskType}. ` +
        "Seed them first: npm run eval:seed",
    );
  }

  const provider = getConfiguredAIProvider();
  const model = getModel();

  const { evalRunId } = await createEvalRun({
    runName: `Rule Review Eval ${promptVersion} ${new Date().toISOString()}`,
    taskType,
    provider,
    model,
    promptVersion,
    totalCases: cases.length,
  });

  for (const evalCase of cases) {
    try {
      const result = await runRuleReviewEvalCase({
        caseId: evalCase.id,
        inputJson: evalCase.input_json,
        expectedJson: evalCase.expected_json,
        promptVersion,
      });

      await saveEvalRunResult({
        evalRunId,
        evalCaseId: evalCase.id,
        status: result.status,
        actualJson: result.actualJson,
        expectedJson: result.expectedJson,
        matchedChecks: result.matchedChecks,
        missingChecks: result.missingChecks,
        extraChecks: result.extraChecks,
        truePositive: result.truePositive,
        falsePositive: result.falsePositive,
        falseNegative: result.falseNegative,
        precision: result.precision,
        recall: result.recall,
        f1: result.f1,
        schemaValid: result.schemaValid,
        safetyPassed: result.safetyPassed,
        latencyMs: result.latencyMs,
        estimatedCostUsd: result.estimatedCostUsd,
      });
    } catch (error) {
      await saveEvalRunResult({
        evalRunId,
        evalCaseId: evalCase.id,
        status: "error",
        expectedJson: evalCase.expected_json,
        schemaValid: false,
        safetyPassed: false,
        errorCode: error instanceof Error ? error.name : "UNKNOWN_ERROR",
        errorMessage: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  await completeEvalRun({
    evalRunId,
  });

  console.log(`Eval run completed: ${evalRunId}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
