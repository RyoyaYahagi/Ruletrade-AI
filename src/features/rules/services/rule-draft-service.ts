import "server-only";

import { createClient } from "@/lib/db/supabase-server";
import { AppError } from "@/lib/errors/app-error";
import { TradeRuleSchema } from "@/schemas/rules/trade-rule-schema";

function getSelectedLabels(answerJson: unknown, answerText?: string): string[] {
  if (typeof answerJson === "object" && answerJson !== null) {
    const value = answerJson as {
      label?: unknown;
      labels?: unknown;
      note?: unknown;
    };
    const labels = Array.isArray(value.labels)
      ? value.labels.filter((label): label is string => {
          return typeof label === "string" && label.trim().length > 0;
        })
      : [];

    if (typeof value.label === "string" && value.label.trim().length > 0) {
      labels.push(value.label);
    }

    if (typeof value.note === "string" && value.note.trim().length > 0) {
      labels.push(value.note);
    }

    if (labels.length > 0) return Array.from(new Set(labels));
  }

  return answerText
    ? answerText
        .split(/\n|、/)
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

function appendUnique(current: string[], additions: string[]): string[] {
  return Array.from(new Set([...current, ...additions]));
}

function getAnswerValue(answerJson: unknown): string | undefined {
  if (
    typeof answerJson === "object" &&
    answerJson !== null &&
    "value" in answerJson
  ) {
    return String((answerJson as { value: unknown }).value);
  }

  return undefined;
}

function getPercentFromAnswer(answerJson: unknown): number | undefined {
  const value = getAnswerValue(answerJson);
  if (!value) return undefined;
  if (value.includes("3")) return 3;
  if (value.includes("5")) return 5;
  if (value.includes("10")) return 10;
  if (value.includes("20")) return 20;
  return undefined;
}

function normalizeEarningsPolicy(value: string | undefined) {
  if (!value) return undefined;
  if (value === "hold_through" || value.includes("hold")) {
    return "hold_through";
  }
  if (value === "avoid_before_earnings" || value.includes("avoid")) {
    return "avoid_before_earnings";
  }
  if (
    value === "review_before_earnings" ||
    value.includes("reduce") ||
    value.includes("review") ||
    value.includes("wait") ||
    value.includes("conditional")
  ) {
    return "review_before_earnings";
  }
  if (value === "undecided") return "undecided";
  return undefined;
}

export async function applyAnswerToRuleJson(params: {
  userId: string;
  sessionId: string;
  questionKey: string;
  answerJson: unknown;
  answerText?: string;
}) {
  const supabase = await createClient();
  const { data: session, error: sessionError } = await supabase
    .from("rule_design_sessions")
    .select("id, rule_json, question_count")
    .eq("id", params.sessionId)
    .eq("user_id", params.userId)
    .single();
  if (sessionError || !session) {
    throw new AppError(
      "NOT_FOUND",
      "ルール作成セッションが見つかりません。",
      404,
    );
  }
  const currentRule = TradeRuleSchema.parse(session.rule_json ?? {});
  const nextRule = structuredClone(currentRule);
  const selectedLabels = getSelectedLabels(params.answerJson, params.answerText);
  switch (params.questionKey) {
    case "investment_thesis":
      nextRule.investmentThesis = params.answerText;
      break;
    case "time_horizon":
      if (
        typeof params.answerJson === "object" &&
        params.answerJson !== null &&
        "value" in params.answerJson
      ) {
        nextRule.timeHorizon = String(
          (params.answerJson as { value: unknown }).value,
        ) as typeof nextRule.timeHorizon;
      }
      break;
    case "entry_price_range":
      if (typeof params.answerJson === "object" && params.answerJson !== null) {
        const value = params.answerJson as {
          min?: number;
          max?: number;
          currency?: string;
        };
        nextRule.entryPlan = {
          ...nextRule.entryPlan,
          targetPriceMin: value.min,
          targetPriceMax: value.max,
          currency:
            (value.currency as typeof nextRule.entryPlan.currency) ?? "JPY",
        };
      }
      break;
    case "stop_loss_rule":
      nextRule.riskManagement = {
        ...nextRule.riskManagement,
        stopLossRule: params.answerText,
      };
      break;
    case "entry_conditions":
    case "entry_trigger":
    case "entry_condition_type":
    case "valuation_threshold":
      nextRule.entryPlan = {
        ...nextRule.entryPlan,
        entryConditions: appendUnique(
          nextRule.entryPlan.entryConditions,
          selectedLabels,
        ),
      };
      break;
    case "exit_conditions":
    case "exit_trigger":
      nextRule.exitPlan = {
        ...nextRule.exitPlan,
        exitConditions: appendUnique(
          nextRule.exitPlan.exitConditions,
          selectedLabels,
        ),
      };
      break;
    case "take_profit_rule":
    case "take_profit_policy":
      nextRule.exitPlan = {
        ...nextRule.exitPlan,
        takeProfitRule: params.answerText,
        exitConditions: appendUnique(
          nextRule.exitPlan.exitConditions,
          selectedLabels,
        ),
      };
      break;
    case "risk_notes":
    case "risk_management":
    case "stop_loss_type":
      nextRule.riskManagement = {
        ...nextRule.riskManagement,
        riskNotes: appendUnique(
          nextRule.riskManagement.riskNotes,
          selectedLabels,
        ),
      };
      if (!nextRule.riskManagement.stopLossRule && params.answerText) {
        nextRule.riskManagement.stopLossRule = params.answerText;
      }
      break;
    case "position_size":
    case "buy_sizing": {
      const percent = getPercentFromAnswer(params.answerJson);
      nextRule.riskManagement = {
        ...nextRule.riskManagement,
        maxPositionPercent: percent ?? nextRule.riskManagement.maxPositionPercent,
      };
      break;
    }
    case "earnings_policy": {
      const value = normalizeEarningsPolicy(getAnswerValue(params.answerJson));
      if (value) {
        nextRule.earningsPolicy = {
          ...nextRule.earningsPolicy,
          policy: value,
        };
      }
      break;
    }
    default:
      nextRule.freeNotes = [nextRule.freeNotes, params.answerText]
        .filter(Boolean)
        .join("\n");
      break;
  }
  const parsed = TradeRuleSchema.parse(nextRule);
  const { data, error } = await supabase
    .from("rule_design_sessions")
    .update({
      rule_json: parsed,
      question_count: (session.question_count ?? 0) + 1,
      status: "in_progress",
    })
    .eq("id", params.sessionId)
    .eq("user_id", params.userId)
    .select("rule_json")
    .single();
  if (error || !data) {
    throw new AppError(
      "INTERNAL_ERROR",
      "ルール草案の更新に失敗しました。",
      500,
      error,
    );
  }
  return data.rule_json;
}
