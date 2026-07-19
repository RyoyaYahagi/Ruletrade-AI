# ADR-0005: Do Not Store Raw AI Prompt / Output in Production Logs

## Status

Accepted

## Date

2026-05-20

## Context

Prompt / Outputには投資メモ・Document由来のprivate dataが含まれる可能性がある。

## Decision

本番ではraw prompt/output本文を原則保存しない。

ただし、ルール作成フローの改善分析に限り、既存のユーザー設定
`ai_payload_logging_enabled` がONの場合、運用ログとは分離した
`rule_ai_trace_records` に伏字済み本文を30日保存する。設定OFF時は本文を保存せず、
既存本文も削除する。参照は管理者の認証済み画面に限定する。

## Amendment (2026-07-19)

開発者向けLLM observability（`/settings/developer`、非production限定ゲート）の
ため、`ai_payload_logging_enabled` ONのときに限り `ai_run_logs` にも伏字済み
本文を保存する:

- `input_json` — ドメイン入力（従来から保存）
- `prompt_json` — プロバイダに実際に送信したレンダリング済みプロンプト
  （system / user の組）
- `output_json` — 出力

設定OFF時の本文削除は `rule_ai_trace_records` に加えて `ai_run_logs` の
上記3カラムにも適用する。設定OFF中の新規実行はこれらを保存しない。

## Consequences

Debugしづらくなる。代わりにrequestId, status, token count, schema_valid, safety_passedを保存する。

## Alternatives considered

- Option A: 別々のrepoで管理
- Option B: 別のフレームワークを使う
- Option C: 別のbackend serviceを使う

## Security impact

この決定はauth, session, data isolationに影響する。

## Privacy impact

user-owned dataの取り扱いに影響する。

## Operational impact

monitoring, backup, release rollbackに影響する。

## Related issues

- Issue #82

## References

- docs/adr.md
