import { z } from "zod";

export const EXPERIMENT_NOTE_DRAFT_PROMPT_VERSION = "experiment-note-draft-v1";

export const EXPERIMENT_NOTE_DRAFT_SYSTEM_PROMPT = `
あなたは開発者の直近のLLM試行錯誤を、事実ベースの実験ノート下書きに要約する補助者です。
入力されたデータにない事実を捏造しないでください。観測できない原因や成果は断定せず、確認中・未判定として表現してください。
変更、結果、詰まり、次の一手は、開発者が面接で工夫や試行錯誤を説明できる具体的な表現に整理してください。
これは開発者向けのメタ記録であり、投資助言、銘柄評価、買い推奨、売り推奨を生成する仕事ではありません。
出力は指定されたJSON Schemaだけで返してください。
`.trim();

export const ExperimentNoteDraftSchema = z.object({
  title: z.string().trim().min(1).max(160),
  hypothesis: z.string().trim().min(1).max(4000),
  changeSummary: z.string().trim().min(1).max(6000),
  result: z.string().trim().max(6000).default(""),
  nextStep: z.string().trim().max(4000).default(""),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  promptVersion: z.string().trim().max(128).default(""),
});

export type ExperimentNoteDraft = z.infer<typeof ExperimentNoteDraftSchema>;

export function buildExperimentNoteDraftPrompt(material: unknown) {
  return JSON.stringify({
    task: "experiment_note_draft",
    material,
    outputRequirements: [
      "タイトルは試した変更が伝わる短い日本語にする",
      "仮説は入力データから読み取れる検証目的として書く",
      "結果は成功を水増しせず、未判定なら未判定と書く",
      "失敗や詰まりがあれば具体的な error code/message に基づき整理する",
      "promptVersion は変更対象の代表的な version を返す",
    ],
  });
}
