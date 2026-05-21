"use client";

type QuestionOption = { value: string; label: string };

const DEFAULT_OPTIONS_BY_QUESTION_KEY: Record<string, QuestionOption[]> = {
  entry_conditions: [
    { value: "earnings_revision", label: "通期予想や営業利益が上方修正されたら" },
    { value: "moving_average_recovery", label: "株価が25日移動平均線を回復したら" },
    { value: "valuation_discount", label: "PERやPBRが過去平均との差で割安だと確認できたら" },
    { value: "breakout", label: "直近3か月の高値を上抜けたら" },
    { value: "staged_entry", label: "一度に買わず、数回に分けて買う" },
  ],
  entry_trigger: [
    { value: "earnings_revision", label: "通期予想や営業利益が上方修正されたら" },
    { value: "moving_average_recovery", label: "株価が25日移動平均線を回復したら" },
    { value: "valuation_discount", label: "PERやPBRが過去平均との差で割安だと確認できたら" },
    { value: "breakout", label: "直近3か月の高値を上抜けたら" },
    { value: "staged_entry", label: "一度に買わず、数回に分けて買う" },
  ],
  entry_condition_type: [
    { value: "earnings_revision", label: "通期予想や営業利益が上方修正されたら" },
    { value: "moving_average_recovery", label: "株価が25日移動平均線を回復したら" },
    { value: "valuation_discount", label: "PERやPBRが過去平均との差で割安だと確認できたら" },
    { value: "breakout", label: "直近3か月の高値を上抜けたら" },
    { value: "staged_entry", label: "一度に買わず、数回に分けて買う" },
  ],
  exit_conditions: [
    { value: "stop_loss_percent", label: "買値から10%下がったら損切りする" },
    { value: "thesis_broken", label: "買った理由が崩れたら売る" },
    { value: "target_reached", label: "目標株価に届いたら一部または全部売る" },
    { value: "earnings_miss", label: "決算内容が想定より悪ければ見直す" },
  ],
  risk_management: [
    { value: "max_position_percent", label: "1銘柄の上限比率を決める" },
    { value: "max_loss_percent", label: "1回の最大損失額を決める" },
    { value: "split_buying", label: "分割購入にする" },
    { value: "avoid_earnings", label: "決算前後は買い増しを控える" },
  ],
  risk_notes: [
    { value: "stop_loss_percent", label: "買値から10%下がったら損切りする" },
    { value: "thesis_broken", label: "買った理由が崩れたら見直す" },
    { value: "earnings_deterioration", label: "業績や会社予想が悪化したら見直す" },
    { value: "sector_weakness", label: "関連市場や市況が悪化したら見直す" },
  ],
  stop_loss_type: [
    { value: "stop_loss_percent", label: "買値から10%下がったら損切りする" },
    { value: "thesis_broken", label: "買った理由が崩れたら見直す" },
    { value: "earnings_deterioration", label: "業績や会社予想が悪化したら見直す" },
    { value: "sector_weakness", label: "関連市場や市況が悪化したら見直す" },
  ],
  earnings_policy: [
    { value: "hold_through", label: "決算をまたいで保有する" },
    { value: "review_before_earnings", label: "決算前に保有比率を見直す" },
    { value: "avoid_before_earnings", label: "決算前に売却してまたがない" },
    { value: "undecided", label: "まだ決めない" },
  ],
};

const MULTIPLE_CHOICE_QUESTION_KEYS = new Set([
  "entry_conditions",
  "entry_trigger",
  "entry_condition_type",
  "exit_conditions",
  "exit_trigger",
  "risk_management",
  "risk_notes",
  "stop_loss_type",
]);

function getOptions(question: {
  question_key?: string;
  question_type: string;
  options?: unknown;
}): QuestionOption[] {
  const defaultOptions = question.question_key
    ? (DEFAULT_OPTIONS_BY_QUESTION_KEY[question.question_key] ?? [])
    : [];

  if (Array.isArray(question.options)) {
    const aiOptions = question.options.filter(
      (option): option is QuestionOption =>
        typeof option === "object" &&
        option !== null &&
        "value" in option &&
        "label" in option &&
        typeof option.value === "string" &&
        typeof option.label === "string",
    );
    const seen = new Set(defaultOptions.map((option) => option.value));
    return [
      ...defaultOptions,
      ...aiOptions.filter((option) => {
        if (
          defaultOptions.length > 0 &&
          option.value !== "undecided" &&
          option.label.length < 12
        ) {
          return false;
        }
        if (seen.has(option.value)) return false;
        seen.add(option.value);
        return true;
      }),
    ];
  }

  return defaultOptions;
}

export function AnswerInput({
  question,
  answerText,
  answerJson,
  onAnswerTextChange,
  onAnswerJsonChange,
}: {
  question: {
    question_key?: string;
    question_type: string;
    options?: unknown;
  };
  answerText: string;
  answerJson: Record<string, unknown>;
  onAnswerTextChange: (value: string) => void;
  onAnswerJsonChange: (value: Record<string, unknown>) => void;
}) {
  const options = getOptions(question);
  const shouldUseGuidedMultipleChoice =
    (question.question_key
      ? MULTIPLE_CHOICE_QUESTION_KEYS.has(question.question_key)
      : false) ||
    question.question_type === "multiple_choice" ||
    (question.question_type === "free_text" && options.length > 0);

  if (shouldUseGuidedMultipleChoice) {
    const selectedValues = Array.isArray(answerJson.values)
      ? answerJson.values.filter((value): value is string => {
          return typeof value === "string";
        })
      : [];
    const selectedLabels = Array.isArray(answerJson.labels)
      ? answerJson.labels.filter((label): label is string => {
          return typeof label === "string";
        })
      : [];

    return (
      <div className="space-y-3">
        <div className="grid gap-2">
          {options.map((option) => {
            const isSelected = selectedValues.includes(option.value);

            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  const nextValues = isSelected
                    ? selectedValues.filter((value) => value !== option.value)
                    : [...selectedValues, option.value];
                  const nextLabels = isSelected
                    ? selectedLabels.filter((label) => label !== option.label)
                    : [...selectedLabels, option.label];

                  onAnswerJsonChange({
                    ...answerJson,
                    values: nextValues,
                    labels: nextLabels,
                  });
                  onAnswerTextChange(nextLabels.join("、"));
                }}
                className={[
                  "w-full rounded-md border border-[#e6e1d8] bg-[#fffdfa] px-4 py-3 text-left text-sm leading-6 transition-colors hover:bg-[#eef5ef]",
                  isSelected ? "border-[#315f52] bg-[#e8f2ec] text-[#24483f]" : "",
                ].join(" ")}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <textarea
          value={String(answerJson.note ?? "")}
          onChange={(event) => {
            const note = event.target.value;
            onAnswerJsonChange({
              ...answerJson,
              note,
            });
            onAnswerTextChange(
              [selectedLabels.join("、"), note].filter(Boolean).join("\n"),
            );
          }}
          rows={3}
          placeholder="自分の基準に合わせて数値や条件を少し具体化できます"
          className="w-full rounded-md border border-[#d8d2c8] bg-[#fffdfa] px-3 py-2 text-sm leading-6"
        />
      </div>
    );
  }

  if (question.question_type === "single_choice") {
    return (
      <div className="space-y-3">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => {
              onAnswerJsonChange({
                value: option.value,
                label: option.label,
              });
              onAnswerTextChange(option.label);
            }}
            className={[
              "w-full rounded-md border border-[#e6e1d8] bg-[#fffdfa] px-4 py-3 text-left text-sm leading-6 transition-colors hover:bg-[#eef5ef]",
              answerJson.value === option.value
                ? "border-[#315f52] bg-[#e8f2ec] text-[#24483f]"
                : "",
            ].join(" ")}
          >
            {option.label}
          </button>
        ))}
      </div>
    );
  }

  if (question.question_type === "price_range") {
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        <input
          type="number"
          placeholder="下限"
          className="rounded-md border border-[#d8d2c8] bg-[#fffdfa] px-3 py-2"
          onChange={(event) => {
            const value = event.target.value;
            onAnswerJsonChange({
              ...answerJson,
              min: value === "" ? undefined : Number(value),
            });
          }}
        />
        <input
          type="number"
          placeholder="上限"
          className="rounded-md border border-[#d8d2c8] bg-[#fffdfa] px-3 py-2"
          onChange={(event) => {
            const value = event.target.value;
            onAnswerJsonChange({
              ...answerJson,
              max: value === "" ? undefined : Number(value),
            });
          }}
        />
        <select
          className="rounded-md border border-[#d8d2c8] bg-[#fffdfa] px-3 py-2"
          value={String(answerJson.currency ?? "JPY")}
          onChange={(event) => {
            onAnswerJsonChange({
              ...answerJson,
              currency: event.target.value,
            });
          }}
        >
          <option value="JPY">JPY</option>
          <option value="USD">USD</option>
          <option value="OTHER">OTHER</option>
        </select>
      </div>
    );
  }

  if (question.question_type === "yes_no") {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => {
            onAnswerJsonChange({
              value: "yes",
              label: "はい",
            });
            onAnswerTextChange("はい");
          }}
          className="rounded-md border border-[#e6e1d8] bg-[#fffdfa] px-4 py-3 text-sm transition-colors hover:bg-[#eef5ef]"
        >
          はい
        </button>

        <button
          type="button"
          onClick={() => {
            onAnswerJsonChange({
              value: "no",
              label: "いいえ",
            });
            onAnswerTextChange("いいえ");
          }}
          className="rounded-md border border-[#e6e1d8] bg-[#fffdfa] px-4 py-3 text-sm transition-colors hover:bg-[#eef5ef]"
        >
          いいえ
        </button>
      </div>
    );
  }

  return (
    <textarea
      value={answerText}
      onChange={(event) => {
        onAnswerTextChange(event.target.value);
        onAnswerJsonChange({
          text: event.target.value,
        });
      }}
      rows={5}
      placeholder="ここに回答を書いてください"
      className="w-full rounded-md border border-[#d8d2c8] bg-[#fffdfa] px-3 py-2 leading-6"
    />
  );
}
